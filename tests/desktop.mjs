import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import JSZip from 'jszip';
import {connect,PORT,sleep} from './cdp.mjs';
import {pdf,epub} from './document-fixtures.mjs';

const exe=resolve(process.argv[2]||'releases/desktop/YIDU-win32-x64/YIDU.exe');
assert(existsSync(exe),'请先打包桌面版');
const profile=mkdtempSync(join(tmpdir(),'yidu-desktop-'));
const args=['--user-data-dir='+profile,'--remote-debugging-port='+PORT,'--disable-gpu','--enable-logging=stderr'];
const launch=()=>spawn(exe,args,{windowsHide:true,stdio:['ignore','ignore','pipe']});
const zip=new JSZip();
const now=new Date().toISOString();
zip.file('canvas.json',JSON.stringify({
  version:4,meta:{title:'旧画布导入测试',createdAt:now,updatedAt:now},viewport:{x:0,y:0,zoom:1},
  groups:[],icons:[],annotations:[],edges:[],package:{version:1,assets:{}},
  blocks:[{id:'test-block',kind:'text',pos:{x:120,y:170},size:{w:360,h:'auto'},
    doc:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'从原画布导入'}]}]}}],
}));
const data=await zip.generateAsync({type:'base64'});

for(let launchIndex=0;launchIndex<2;launchIndex++){
  const app=launch();
  let logs='';
  app.stderr.on('data',s=>logs+=s);
  try{
    const c=await connect(), run=expr=>c.evaluate(expr);
    const wait=async expr=>{
      for(let i=0;i<75;i++){if(await run('!!('+expr+')'))return;await sleep(120)}
      throw Error('等待超时 '+expr+' '+await run("location.href+' '+document.body?.innerText?.slice(0,380)"));
    };
    await wait("document.querySelector('.library-trigger:not(:disabled)')");
    assert.equal(await run("location.href"),'yidu://app/');
    assert.equal(await run("document.title"),'已读');
    assert.equal(await run("typeof window.require"),'undefined');
    assert.equal(await run("typeof window.yiduDesktop?.onClose"),'function');
    assert.equal(await run("typeof window.__canvasStore"),'undefined');
    const second=launch();
    try{await once(second,'exit',{signal:AbortSignal.timeout(7500)})}finally{if(second.exitCode===null)second.kill()}
    assert.equal(app.exitCode,null);
    if(launchIndex===0){
      console.log('PASS 独立窗口、应用来源和渲染进程隔离');
      for(const path of ['fonts/reader/ma.woff2','pdfjs/cmaps/Adobe-GB1-UCS2.bcmap','paper-fiber.svg']){
        assert.equal(await run("fetch('/"+path+"').then(r=>r.status)"),200,path);
      }
      assert.equal(await run("fetch('/main.cjs').then(r=>r.status)"),404);
      assert.equal(await run("fetch('/__canvas/read-web',{method:'POST'}).then(r=>r.status)"),403);
      assert.equal(await run("fetch('/__canvas/read-web',{method:'OPTIONS'}).then(r=>r.status)"),403);
      const denied=await run(`fetch('/__canvas/read-web',{method:'POST',headers:{'Content-Type':'application/json','X-Canvas-Reader':'1'},body:JSON.stringify({url:'http://127.0.0.1/'})}).then(async r=>[r.status,await r.text()])`);
      assert.equal(denied[0],400,JSON.stringify(denied));
      assert.match(denied[1],/公网/);
      console.log('PASS 字体、PDF 资源和网页读取边界');
      await run("document.querySelector('.library-trigger').click()");
      await wait("document.querySelector('.yidu-example')");
      await run("document.querySelector('.yidu-example').click()");
      await wait("document.body.innerText.includes('差序格局')");
      await sleep(650);
      await c.screenshot('tests/shots/desktop.png');
      console.log('PASS 单实例和示例画布');
      await run(`document.querySelector('.edge-interactive path[stroke=transparent]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);
      await wait("document.querySelector('.desktop-text-dialog input')");
      await c.type('联想到');
      await run("document.querySelector('.desktop-text-dialog button[type=submit]').click()");
      await wait("document.querySelector('.edge-label')?.textContent.includes('联想到')");
      console.log('PASS 桌面连线文字输入');
      await run(`(()=>{
        const dt=new DataTransfer(),file=document.querySelector('.file-library input[type=file]');
        dt.items.add(new File([Uint8Array.from(atob('${data}'),c=>c.charCodeAt(0))],'旧笔记.canvas.zip'));
        file.files=dt.files;file.dispatchEvent(new Event('change',{bubbles:true}));
      })()`);
      await wait("document.querySelector('.library-trigger:not(:disabled)')?.innerText.includes('旧画布导入测试')&&document.querySelector('[data-block-id=test-block] .ProseMirror p')?.textContent.includes('从原画布导入')");
      await sleep(450);
      console.log('PASS 导入 .canvas.zip');
      const [x,y]=await run(`(()=>{const r=document.querySelector('[data-block-id=test-block] .ProseMirror p').getBoundingClientRect();return [r.x+32,r.y+r.height/2]})()`);
      await c.dblclick(x,y);
      await sleep(250);
      await wait("document.activeElement.matches('.ProseMirror')");
      await c.type('关闭前新增');
      await wait("document.body.innerText.includes('关闭前新增')");
    }else{
      await wait("document.body.innerText.includes('旧画布导入测试')&&document.body.innerText.includes('关闭前新增')");
      console.log('PASS 重开恢复画布和最后输入');
      await run(`(()=>{
        const dt=new DataTransfer();
        for(const [name,data] of [['阅读.pdf','${pdf()}'],['测试.epub','${epub}']]){
          dt.items.add(new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],name));
        }
        document.querySelector('.canvas-viewport').dispatchEvent(new DragEvent('drop',{dataTransfer:dt,clientX:480,clientY:290,bubbles:true}));
      })()`);
      await wait("document.querySelectorAll('[data-book-block]').length===2");
      const open=i=>run(`document.querySelectorAll('[data-book-block]')[${i}].dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);
      await open(0);
      await wait("document.querySelector('.pdf-text')?.textContent?.includes('Document')");
      await run(`(()=>{
        const el=document.querySelector('.pdf-text span'),range=new Range();
        range.selectNodeContents(el);getSelection().removeAllRanges();getSelection().addRange(range);
        el.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));
      })()`);
      await wait("document.querySelector('.page-highlight')");
      await run("document.querySelector('.page-highlight').click()");
      await wait("document.querySelector('.quote-jump')&&document.querySelector('[data-source-link]')");
      await run("document.querySelector('[title=关闭阅读]').click()");
      await wait("!document.querySelector('.reader-panel')");
      await open(1);
      await wait("document.querySelector('.epub-view iframe')?.contentDocument?.body?.textContent.includes('章节a')");
      console.log('PASS PDF 高亮引文、来源连线和 EPUB 正文');
    }
    const done=once(app,'exit',{signal:AbortSignal.timeout(10000)});
    if(process.platform==='win32'){
      execFileSync('powershell.exe',['-NoProfile','-Command',
        `if (!(Get-Process -Id ${app.pid}).CloseMainWindow()) {exit 1}`],{windowsHide:true});
    }else await c.send('Page.close');
    const [code]=await done;
    assert.equal(code,0);
  }catch(e){
    console.error(logs.slice(-2600));
    throw e;
  }finally{if(app.exitCode===null)app.kill()}
}

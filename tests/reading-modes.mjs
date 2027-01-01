import {launchChrome,connect,freshNavigate,sleep,check,summarize} from './cdp.mjs';
const results=[],chrome=await launchChrome();
try{
  const c=await connect(),run=s=>c.evaluate(s),errors=[];
  c.on('Runtime.exceptionThrown',e=>errors.push(e.exceptionDetails.exception?.description??e.exceptionDetails.text));
  const verify=async(name,expr)=>check(results,name,!!await run(expr));
  const click=async sel=>{await run('document.querySelector('+JSON.stringify(sel)+').click()');await sleep(160)};
  const mode=async id=>{await click('.more-options');await click('[data-mode='+id+']');await sleep(200)};
  const shot=async id=>{await run('document.fonts.ready.then(()=>true)');await sleep(220);await c.screenshot('tests/shots/mode-'+id+'.png')};
  await freshNavigate(c,'http://localhost:5173/');
  await run(`(async()=>{
    const {textDoc}=await import('/src/canvas/duplicate.ts');
    window.st=window.__canvasStore.getState;
    const text='小夏刚搬来的时候，每天出门都会碰见住在对门的老人。两个人互相点点头，谁也没多说一句。过了半年，她去外地出差，临走前把备用钥匙交给了他。';
    const more='如果问她，究竟是从哪一天开始信任这个邻居的，她大概说不上来。也许是第一次替她收下快递，也许是那个下雨的傍晚，老人把她晾在院子里的被单收了回来。';
    const last='她记得的是几件零碎的小事。每件事都很小，小到不用专门道谢。等到要把钥匙交出去的时候，那些小事却已经替她作了决定。';
    const doc=textDoc('巷子里的钥匙\\n'+text+'\\n'+more+'\\n'+last);
    doc.content[0].type='heading';doc.content[0].attrs={level:1};
    const msg=(text,marks)=>({type:'text',text,marks});
    doc.content[3].content=[msg(last.slice(0,13)),msg(last.slice(13,29),[{type:'highlight',attrs:{color:'#f3ddad'}}]),msg(last.slice(29))];
    window.main=st().addTextBlock({x:120,y:111},doc);
    st().updateBlock(main,{style:{font:'song',fontSize:20},size:{w:650,h:'auto'}});
    const side=st().addTextBlock({x:870,y:210},textDoc('熟悉感\\n反复见面使人觉得熟悉。愿意交出钥匙，还需要亲眼见过对方怎样处理一件小事。'));
    st().updateBlock(side,{style:{font:'song',fontSize:18},size:{w:312,h:'auto'}});
    st().addEdge({from:{target:{type:'point',pos:{x:750,y:475}}},to:{target:{type:'point',pos:{x:866,y:296}}},directed:true,style:{color:'#437870',width:1.5}});
    window.book=st().addBookBlock(new Blob([text+'\\n'+more+'\\n'+last]),'巷子里的钥匙.txt',{x:890,y:65});
    st().setSelection({type:'none'});
    window.spanPoint=(selector,term)=>{
      const root=document.querySelector(selector),t=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
      let el;
      while(el=t.nextNode()){
        const start=el.data.indexOf(term);if(start<0)continue;
        const r=document.createRange();r.setStart(el,start);r.setEnd(el,start+term.length);
        const box=r.getBoundingClientRect();return [box.left+1,box.top+box.height/2,box.right-1];
      }
    };
  })()`);
  await sleep(900);
  const select=async(sel,term,edit=false)=>{
    const [x,y,x2]=await run('spanPoint('+JSON.stringify(sel)+','+JSON.stringify(term)+')');
    if(edit){await c.dblclick(x,y);await sleep(240)}
    await c.drag(x,y,x2,y);await sleep(210);
  };
  await select('.ProseMirror','信任',true);
  await run("document.querySelector('.selection-toolbar .circle-word').dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true}))");
  await sleep(200);await c.click(796,630);await sleep(360);
  await verify('文字块选词圈注',"document.querySelector('.decoration-circle')?.textContent==='信任'");
  await verify('高亮只覆盖下半行',"getComputedStyle(document.querySelector('.ProseMirror mark')).backgroundImage.includes('57%')");
  await click('[aria-label="文字工具"]');
  await verify('文字菜单只保留文字和文字框',"[...document.querySelectorAll('.tool-menu kbd')].map(k=>k.textContent).join('')==='TB'");
  await click('.tool-menu button');
  await c.click(880,462);await sleep(290);
  await run("st().updateBlock(st().blocks.at(-1).id,{style:{font:'wenkai',fontSize:20,marginal:true}})");await sleep(100);
  await c.type('多见几次就能信任吗？');await sleep(140);
  await c.key('keyDown','Enter','Enter');await c.key('keyUp','Enter','Enter');await c.type('再找一个反例。');await sleep(200);await c.click(803,625);
  await verify('兼容旧旁注的文楷，文字可编辑',"document.querySelector('[data-marginal]')?.textContent.includes('反例')&&st().blocks.at(-1).style.font==='wenkai'");
  await click('.text-expand');
  const inks={classic:'#76522b',parallel:'#80551f',paper:'#824827',dark:'#efd5a3'};
  const previews=[];
  for(const id of Object.keys(inks)){
    await mode(id);await shot(id);
    await verify(id+' 主工具仅显示图标，保留提示',"[...document.querySelectorAll('.canvas-dock .dock-btn')].every(b=>b.dataset.tip&&b.ariaLabel&&b.innerText.trim()==='')");
    const clip=await run(`(()=>{const r=document.querySelector('.inline-question').getBoundingClientRect();return {x:r.x-28,y:r.y-22,width:r.width+56,height:r.height+40,scale:1}})()`);
    const {data}=await c.send('Page.captureScreenshot',{format:'png',clip});
    previews.push({name:await run("document.querySelector('[data-mode="+id+"]').textContent"),data});
    await verify(id+' 引用、模型与发送按钮使用同一主题色',`(()=>{
      const input=document.querySelector('.inline-question'),ink=getComputedStyle(input).getPropertyValue('--island-ink').trim();
      const probe=document.createElement('span');probe.style.color=ink;input.append(probe);
      const expected=getComputedStyle(probe).color;probe.remove();
      return ink==='${inks[id]}'&&['.reference-button','.composer-model','.photo-button'].every(sel=>getComputedStyle(input.querySelector(sel)).color===expected)
        &&getComputedStyle(input.querySelector('.composer-send')).backgroundColor===getComputedStyle(input.querySelector('.reference-button')).backgroundColor
    })()`);
    await verify(id+' 浮岛可见，与绘图工具分开',`document.querySelector('.fold-question').ariaExpanded==='true'&&document.querySelector('.canvas-dock').getBoundingClientRect().top-document.querySelector('.inline-question').getBoundingClientRect().bottom>=18`);
    await verify(id+' 纸纹和模式同步',`document.documentElement.dataset.theme==='${id}'&&getComputedStyle(document.querySelector('.canvas-viewport')).backgroundImage.includes('paper-fiber')===${id!=='dark'}`);
  }
  await click('.fold-question');await shot('folded');await mode('paper');await mode('dark');
  await verify('折叠态跟随夜读配色',"getComputedStyle(document.querySelector('.fold-question')).color==='rgb(239, 213, 163)'");
  await verify('手动收起不被切换主题打断',"document.querySelector('.fold-question').ariaExpanded==='false'");
  await click('.fold-question');await verify('提问仍可用',"!!document.querySelector('.inline-question input')");await click('.fold-question');
  await click('.top-bar [title*="侧边栏"]');await shot('sidebar');await click('.top-bar [title*="侧边栏"]');
  await run("document.querySelector('[data-book-block]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
  await sleep(680);
  await verify('阅读器同步夜读',"document.querySelector('.reader-panel')?.dataset.paper==='night'");
  await select('.reader-text','信任');await click('.reader-select-toolbar .circle-word');
  await verify('文稿圈注写入锚点',"st().getBlock(book).annotations[0]?.type==='circle'&&document.querySelector('.book-ann-circle')?.textContent==='信任'");
  await shot('reader');
  await mode('paper');
  await verify('退出夜读恢复纸面',"document.querySelector('.reader-panel')?.dataset.paper==='paper'");
  await sleep(650);await c.send('Page.reload');await sleep(1900);
  await verify('重开仍保留折叠偏好',"document.querySelector('.fold-question').ariaExpanded==='false'");
  await verify('重开恢复模式、圈注和文稿标注',"document.documentElement.dataset.theme==='paper'&&document.querySelector('.decoration-circle')?.textContent==='信任'&&__canvasStore.getState().blocks.some(b=>b.kind==='book'&&b.annotations[0]?.type==='circle')");
  // 用各个真实画布的局部截图并列对照，保留纸纹与阴影。
  await run(`(async()=>{
    const gallery=document.createElement('div');
    gallery.style.cssText='position:fixed;inset:0;z-index:5000;background:#fff;display:grid;grid-template-columns:82px 464px;grid-auto-rows:88px;row-gap:1px;align-items:center;justify-items:center;color:#494137;font:15px system-ui';
    document.body.append(gallery);
    for(const {name,data} of ${JSON.stringify(previews)}){
      const label=document.createElement('span'),img=new Image();
      label.textContent=name;img.src='data:image/png;base64,'+data;
      gallery.append(label,img);await img.decode();
    }
  })()`);
  const {data}=await c.send('Page.captureScreenshot',{format:'png',clip:{x:0,y:0,width:546,height:355,scale:1}});
  const {writeFile}=await import('node:fs/promises');
  await writeFile('tests/shots/island-themes.png',Buffer.from(data,'base64'));
  check(results,'无脚本异常',!errors.length,JSON.stringify(errors));
}finally{chrome.kill();if(!summarize(results))process.exitCode=1}

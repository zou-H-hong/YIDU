import {launchChrome,connect,freshNavigate,sleep,check,summarize} from './cdp.mjs';
import {writeFile,mkdir} from 'node:fs/promises';
const results=[],chrome=await launchChrome();
try{
  const c=await connect(),errors=[];
  c.on('Runtime.exceptionThrown',e=>errors.push(e.exceptionDetails.text));
  const run=expr=>c.evaluate(expr);
  const verify=async(name,expr)=>check(results,name,!!await run(expr));
  const key=async(k,code=k)=>{await c.key('keyDown',k,code);await c.key('keyUp',k,code);await sleep(140)};
  const click=async sel=>{await c.click(...await run('center('+JSON.stringify(sel)+')'));await sleep(150)};
  const shot=async(name,x,y,width,height)=>{
    await mkdir('tests/shots',{recursive:true});
    const {data}=await c.send('Page.captureScreenshot',{format:'png',clip:{x,y,width,height,scale:1.5}});
    await writeFile('tests/shots/'+name+'.png',Buffer.from(data,'base64'));
  };
  await freshNavigate(c,'http://localhost:5173/');
  for(let n=0;n<50&&!await run('!!window.__canvasStore&&!!document.querySelector(".more-options")');n++)await sleep(100);
  await run(`window.st=__canvasStore.getState;
    window.q=sel=>document.querySelector(sel);
    window.rect=sel=>q(sel).getBoundingClientRect();
    window.center=sel=>{const r=rect(sel);return [r.x+r.width/2,r.y+r.height/2]};
    st().setViewport({x:0,y:0,zoom:1});
    window.sign=(name,x,y,w,h)=>{
      const id=st().addIcon({kind:'custom',sign:name,symbolSize:w,pos:{x,y}});
      if(h)st().updateIcon(id,{symbolHeight:h});
      return id;
    };
    window.first=sign('split',180,214,96);
    st().setSelection({type:'icon',iconId:first});`);
  await sleep(180);
  const stretch=async(dir,dx,dy)=>{
    const [x,y]=await run(`center('[data-resize=${dir}]')`);
    await c.drag(x,y,x+dx,y+dy,9);await sleep(150);
  };
  await verify('旧版符号按正方形显示，提供八个拉伸点',`rect('.logic-icon').height===96&&document.querySelectorAll('.symbol-resize').length===8`);
  await stretch('e',60,30);
  await verify('向右拖只改宽度',`rect('.logic-icon').width===156&&rect('.logic-icon').height===96`);
  await stretch('n',15,-52);
  await verify('上边拉伸保持下边不动',`rect('.logic-icon').height===148&&rect('.logic-icon').bottom===310`);
  await click('.sign-rotate');
  await verify('旋转后框中心不漂移',`rect('.logic-icon').width===148&&rect('.logic-icon').height===156&&center('.logic-icon').join()==='258,236'`);
  await run(`st().updateIcon(first,{symbolSize:96,symbolHeight:104,rotation:0,attach:{type:'free',pos:{x:180,y:216}}});
    sign('split',337,108,96,320);sign('split',500,185,168,166);
    sign('step',180,470,104,68);sign('step',274,470,104,68);sign('step',368,470,104,68);
    sign('step',530,470,138,68);st().setSelection({type:'none'})`);
  await sleep(200);
  await verify('不同长宽比的符号线宽一致',`[...document.querySelectorAll('.logic-icon path')].every(p=>getComputedStyle(p).strokeWidth==='2.5px'&&p.getBBox().width>80)`);
  await shot('adaptive-signs',130,70,590,510);
  await run(`st().setViewport({x:0,y:0,zoom:1.5});st().setSelection({type:'icon',iconId:first})`);
  await sleep(160);
  await stretch('se',45,30);
  await verify('放大画布后角点按画布尺寸拉伸',`st().icons[0].symbolSize===126&&st().icons[0].symbolHeight===124`);
  await run("st().setViewport({x:0,y:0,zoom:1});st().setSelection({type:'none'})");await sleep(150);
  await verify('右键不绑定快捷菜单',`q('.logic-icon').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))&&!q('.quick-text')`);
  for(const [i,tool] of ['curve','straight','ellipse','rect'].entries()){
    await c.dblclick(1140,180);await sleep(130);
    await click('.quick-text [data-'+(i<2?'line':'mark')+'-tool='+tool+']');
    const y=114+i*116;
    await c.drag(806,y,1030,y+75,10);await sleep(150);
    await verify('双击菜单落笔 '+tool,i<2?`st().edges.at(-1)?.style.shape==='${tool}'`:`st().icons.at(-1)?.mark.shape==='${tool}'`);
    await key('Escape');
  }
  await run(`(async()=>{
    const {textDoc}=await import('/src/canvas/duplicate.ts');
    const note=st().addTextBlock({x:70,y:572},textDoc('如何整理复杂关系'));
    st().setSelection({type:'block',blockIds:[note],iconIds:[first]});
  })()`);await sleep(170);
  await c.dblclick(1170,320);await sleep(180);await click('.quick-text [data-action=diagram]');
  await verify('图解保留双击前的文字与符号，等待用户发送',`q('.inline-question input').value.includes('图解')&&q('.inline-question .reference-count')?.textContent==='2'&&document.activeElement===q('.inline-question input')&&!q('.ai-reply')`);
  await sleep(850);await c.send('Page.reload');await sleep(1700);
  await verify('重新打开画布后保留独立宽高',`__canvasStore.getState().icons.some(i=>i.sign==='split'&&i.symbolSize===126&&i.symbolHeight===124)`);
  check(results,'无脚本异常',!errors.length,JSON.stringify(errors));
}finally{chrome.kill();if(!summarize(results))process.exitCode=1}

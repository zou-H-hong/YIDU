import { launchChrome, connect, freshNavigate, sleep, check, summarize } from './cdp.mjs';
import {mkdirSync,writeFileSync} from 'node:fs';
const chrome=await launchChrome(),results=[];
try {
  const c=await connect(), errors=[];
  c.on('Runtime.exceptionThrown',e=>errors.push(e.exceptionDetails.text));
  const run=x=>c.evaluate(x);
  const click=async sel=>{
    const p=await run(`(() => {const r=document.querySelector('${sel}').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
    await c.click(...p);await sleep(85);
  };
  const draw=async preset=>{
    await click('[aria-label="连线与标注"]');
    await click('[data-line-tool="'+preset+'"]');
  };
  const last=()=>run('window.__canvasStore.getState().edges.at(-1)');
  const shot=async(name,x,y,width,height)=>{
    mkdirSync('tests/shots',{recursive:true});
    const {data}=await c.send('Page.captureScreenshot',{format:'png',clip:{x,y,width,height,scale:1.35}});
    writeFileSync('tests/shots/'+name+'.png',Buffer.from(data,'base64'));
  };
  await freshNavigate(c,'http://localhost:5173/');
  await click('[aria-label="连线与标注"]');
  check(results,'菜单只保留曲线、直线、圆圈和方框',await run("[...document.querySelectorAll('.mark-menu button')].map(b=>b.dataset.lineTool||b.dataset.markTool).join(',')==='curve,straight,ellipse,rect'"));
  await click('[aria-label="连线与标注"]');
  // 模拟旧版横线预设，确保已有线仍然可编辑。
  await run("__connectStore.getState().startFreeReady('horizontal')");await sleep(140);
  await click('[aria-label="虚线"]');
  await click('[aria-label="起点样式"]');
  await click('[data-cap="dot"]');
  await click('[aria-label="终点样式"]');
  await click('[data-cap="arrow"]');
  await c.mouse('mousePressed',442,481,{clickCount:1});
  await c.mouse('mouseMoved',942,532);
  await sleep(100);
  const ink=preview=>run(`(() => {
    const el=document.querySelector('${preview?'.edge-preview':'[data-edge-kind=annot]'}');
    return [el,el.parentElement.querySelector('${preview?'.edge-preview-start':'.edge-start'}'),el.parentElement.querySelector('${preview?'.edge-preview-arrow':'.edge-arrow'}')].map(x=>[x.getAttribute('d'),x.getAttribute('stroke'),x.getAttribute('stroke-dasharray')]);
  })()`);
  const before=await ink(true);
  await c.mouse('mouseReleased',942,532,{clickCount:1});await sleep(130);
  const line=await last();
  check(results,'虚横线两端与预览一致',JSON.stringify(before)===JSON.stringify(await ink(false))&&line.to.target.pos.y===481&&line.style.dashed&&line.style.startCap==='dot'&&line.style.endCap==='arrow');
  check(results,'横线只显示端点',await run("!document.querySelector('.edge-add-point')&&document.querySelectorAll('.edge-endpoint').length===2"));
  await c.drag(942,481,965,418);await sleep(130);
  check(results,'横线移端点仍然水平',(await last()).to.target.pos.y===481);
  for(const cap of ['ring','bar','triangle','none','arrow']) {
    await click('[aria-label="终点样式"]');await click('[data-cap="'+cap+'"]');
    const p=await last();
    check(results,'独立更换终点 '+cap,p.style.endCap===cap&&p.style.startCap==='dot'&&p.style.dashed);
  }
  await draw('straight');
  await c.mouse('mousePressed',442,551,{clickCount:1,modifiers:8});
  await c.mouse('mouseMoved',965,575,{modifiers:8});await sleep(100);
  await c.mouse('mouseReleased',965,575,{clickCount:1});await sleep(90);
  const straight=await last();
  check(results,'直线 Shift 约束，提前松开仍与预览一致',straight.style.shape==='straight'&&straight.to.target.pos.y===551);
  await draw('straight');await click('[aria-label="虚线"]');
  await c.drag(442,610,965,610);await sleep(130);
  const dashed=await last();
  check(results,'直线可切换为无箭头虚线',dashed.style.dashed&&dashed.style.endCap==='none'&&!dashed.directed);
  await c.click(150,490);
  await run(`(() => {
    const st=window.__canvasStore.getState();
    const name='如何阅读一本书';
    const quote='读完一本书，能够用自己的话讲清楚作者在回答什么问题，是理解的开始。';
    const book=st.addBookBlock(new Blob([quote]),name+'.epub',{x:310,y:158});
    st.updateBlock(book,{accent:'#4a8f91'});
    const q=st.addQuoteBlock({bookBlockId:book,annotationId:'a',quote,source:{bookName:name,pageLabel:'第 2 节'}});
    st.updateBlock(q,{pos:{x:812,y:115}});
    st.updateBookAnnotations(book,[{id:'a',quoteBlockId:q,locator:{section:'1'},type:'highlight',anchor:{exact:quote,prefix:'',suffix:''}}]);
    window.__example={book,q};
    const a=st.addTextBlock({x:310,y:310},{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'从问题出发'}]}]});
    const b=st.addTextBlock({x:860,y:355},{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'用自己的话复述'}]}]});
    window.__example.a=a;window.__example.b=b;
    for(const id of [a,b])st.updateBlock(id,{size:{w:215,h:75}});
    st.setSelection({type:'none'});st.setEditingBlock(null);
    st.addEdge({kind:'ai',directed:true,from:{target:{type:'text',blockId:a,anchorId:'word'}},to:{target:{type:'block',blockId:b,side:'auto'}}});
  })()`);
  await sleep(480);
  const aiPath=()=>run(`(() => {const p=document.querySelector('[data-edge-kind=ai]'); return [p.getAttribute('d'),p.getAttribute('stroke'),p.parentNode.querySelectorAll('path').length]})()`);
  const first=await aiPath();
  check(results,'AI 关联线四边中点与渐变光晕',first[0].startsWith('M525 ')&&first[1].startsWith('url(#ai-')&&first[2]===4,first[0]);
  const shadow=()=>run("getComputedStyle(document.querySelector('.quote-card')).boxShadow");
  const base=await shadow();
  await c.mouse('mouseMoved',902,169,{buttons:0});await sleep(310);
  check(results,'引文卡磨砂且悬停浮起',base!==await shadow()&&await run("getComputedStyle(document.querySelector('.quote-card')).backdropFilter.includes('blur')"));
  await c.mouse('mouseMoved',718,465,{buttons:0});await sleep(310);
  await shot('quote-lines',254,74,884,390);
  await c.click(604,481);await sleep(130);await click('[aria-label="终点样式"]');
  await shot('line-settings',378,135,620,390);
  await c.key('keyDown','Escape','Escape');await c.key('keyUp','Escape','Escape');await sleep(100);
  check(results,'Esc 先收起端点菜单',await run("!document.querySelector('.cap-menu')&&!!document.querySelector('.edge-toolbar')"));
  await run("window.__canvasStore.getState().updateBlock(window.__example.b,{pos:{x:310,y:550}})");
  await sleep(180);
  const moved=await aiPath();
  check(results,'块改为上下排布后 AI 切换纵向锚点',moved[0].startsWith('M417.5 ')&&moved[0].endsWith('417.5 550'),moved[0]);
  await draw('curve');
  await c.drag(525,347,525,587);await sleep(120);
  const free=await last();
  check(results,'人工绘制经过框边也保持自由端点',free.from.target.type==='point'&&free.to.target.type==='point');
  await run("window.__dropFiles([{name:'附件.zip',data:btoa('test')}],100,120)");
  await sleep(150);
  await click('.asset-file');
  check(results,'附件四边锚点都能命中',await run(`(() => {
    const nodes=[...document.querySelectorAll('.asset-file .block-port')];
    return nodes.length===4&&nodes.every(node=>{
      const r=node.getBoundingClientRect();
      return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===node
    });
  })()`));
  const saved=await run("window.__canvasStore.getState().toCanvasFile().edges[0].style");
  check(results,'画布文件保留形状、线型和两端样式',saved.shape==='horizontal'&&saved.startCap==='dot'&&saved.endCap==='arrow'&&saved.dashed);
  check(results,'没有运行错误',!errors.length,errors.join(','));
}finally{chrome.kill();if(!summarize(results))process.exitCode=1}

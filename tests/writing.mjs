import {launchChrome,connect,freshNavigate,sleep,check,summarize} from './cdp.mjs';

const results=[],chrome=await launchChrome();
try {
  const c=await connect();
  const errors=[];
  c.on('Runtime.exceptionThrown', e=>errors.push(e.exceptionDetails.text));
  const run=expr=>c.evaluate(expr);
  const read=expr=>run(`(({blocks,icons})=>${expr})(window.__canvasStore.getState())`);
  const tick=()=>sleep(120);
  const center=sel=>run(`(() => {
    const r=document.querySelector('${sel}').getBoundingClientRect();
    return [r.x+r.width/2,r.y+r.height/2];
  })()`);
  const click=async sel=>{await c.click(...await center(sel));await tick()};
  const tool=async text=>{
    if(text==='标注') return click('[aria-label="连线与标注"]');
    if(text==='文字框'){
      await click('[aria-label="文字工具"]');
      const index=await run("[...document.querySelectorAll('.tool-menu button')].findIndex(b=>b.querySelector('kbd')?.textContent==='B')");
      return click('.tool-menu button:nth-child('+(index+1)+')');
    }
    const pt=await run(`(() => {
      const r=Array.from(document.querySelectorAll('.dock-btn')).find(b=>b.ariaLabel==='${text}').getBoundingClientRect();
      return [r.x+r.width/2,r.y+r.height/2];
    })()`);
    await c.click(...pt);await tick();
  };
  const key=async k=>{await c.key('keyDown',k,k);await c.key('keyUp',k,k);await tick()};
  const type=async text=>{await c.send('Input.insertText',{text});await tick()};
  const select=async (sel,value)=>{
    await run(`(() => {
      const s=document.querySelector('${sel}');
      s.value='${value}';s.dispatchEvent(new Event('change',{bubbles:true}));
    })()`);await tick();
  };
  await freshNavigate(c,'http://localhost:5173/#demo');
  await run("localStorage.removeItem('text-canvas.font');localStorage.removeItem('text-canvas.reader.settings')");
  await freshNavigate(c,'http://localhost:5173/#demo');
  const box=sel=>run(`document.querySelector('${sel}').getBoundingClientRect().toJSON()`);
  const free=()=>box('.free-text');
  await tool('文字');await c.click(165,456);await tick();
  check(results,'文字落点立即可输入，无框无占位',await run(`(() => {
    const b=document.querySelector('.free-text'), s=getComputedStyle(b);
    return b.contains(document.activeElement)&&s.borderWidth==='0px'&&s.backgroundColor==='rgba(0, 0, 0, 0)'&&b.offsetWidth<8;
  })()`));
  await key('l');await key('h');
  check(results,'输入过程中单键不触发画布工具',await run("window.__connectStore.getState().mode==='none' && document.activeElement.closest('.free-text')!=null && !document.querySelector('.is-space-down')"));
  await type('理解');const a=await free();
  await type('是用自己的话讲出来');const b=await free();
  check(results,'文字随输入向右扩展，默认黑体',a.width<50&&b.width>a.width+100&&a.height===b.height&&await read("blocks.at(-1).style.font==='hei'"),JSON.stringify([a.width,b.width]));
  await key('Enter');await type('从今天开始。');
  check(results,'回车扩展高度', (await free()).height>b.height+10);
  await key('Escape');await select('.block-toolbar [title="字体"]','kai');
  check(results,'切换字体',await run("getComputedStyle(document.querySelector('.free-text .ProseMirror')).fontFamily.includes('KaiTi')"));
  await c.screenshot('tests/shots/free-text.png');
  await click('.font-default');
  await tool('文字框');await c.click(675,480);await tick();await type('每日回顾，留下最重要的一句话。');
  check(results,'新建文字框使用选定的默认字体',await read("blocks.at(-1).style.font==='kai' && !blocks.at(-1).freeText"));
  await key('Escape');
  await c.screenshot('tests/shots/block-font.png');
  await tool('文字');await c.click(910,540);await tick();await key('Escape');
  check(results,'退出空文字自动清理',await read("blocks.length===4"));
  await tool('标注');await click('[data-mark-tool="ellipse"]');
  const orig=await read("blocks[0].pos");
  await c.drag(163,184,470,236,7);await tick();
  const mark=await read("icons.at(-1)");
  check(results,'框内起笔不会移动正文',JSON.stringify(orig)===JSON.stringify(await read('blocks[0].pos'))&&mark.mark.shape==='ellipse');
  check(results,'标注内部穿透到文字框',await run("!!document.elementFromPoint(266,206).closest('[data-block-id]')"));
  await click('.edge-toolbar [aria-label="靛蓝"]');
  await click('.edge-toolbar [aria-label="虚线"]');
  await c.drag(...await center('[data-corner="se"]'),490,243,6);await tick();
  check(results,'拖角改变大小，保留颜色与线型',await read("icons[0].mark.w===327&&icons[0].mark.style.dashed&&icons[0].mark.style.color==='#2d5fa8'"));
  await c.drag(326,184,338,179,5);await tick();
  check(results,'拖边移动标注',await read("icons[0].attach.pos.x===175"));
  await tool('标注');await click('[data-mark-tool="rect"]');
  await c.drag(430,520,135,420,8);await tick();
  check(results,'反向拖画矩形',await read("icons[1].mark.shape==='rect'&&icons[1].mark.w===295&&icons[1].attach.pos.y===420"));
  await c.click(1040,560);await tick();
  await tool('标注');
  await c.screenshot('tests/shots/writing.png');
  await click('[data-mark-tool="ellipse"]');
  await c.mouse('mousePressed',530,530,{clickCount:1});await c.mouse('mouseMoved',608,556,{modifiers:8});await tick();
  const preview=await box('.mark-preview');
  await c.mouse('mouseReleased',608,556,{clickCount:1});await tick();
  check(results,'Shift 正圆，松手与预览一致',preview.width===preview.height&&await read("icons[2].mark.w===icons[2].mark.h"));
  await key('Delete');
  await tool('标注');await click('[data-mark-tool="rect"]');
  await c.mouse('mousePressed',540,520,{clickCount:1});await c.mouse('mouseMoved',570,580);
  await key('Escape');await c.mouse('mouseReleased',570,580,{clickCount:1});await tick();
  check(results,'删除与取消绘制',await read('icons.length===2'));
  await run("window.__canvasStore.getState().loadCanvas(JSON.parse(JSON.stringify(window.__canvasStore.getState().toCanvasFile())))");
  await tick();
  check(results,'画布重开保留文字、字体与两处标注',await run(`document.querySelectorAll('[data-mark]').length===2&&document.querySelector('.free-text').textContent.includes('理解')&&window.__canvasStore.getState().blocks[2].style.font==='kai'`));
  await run("window.__dropFiles([{name:'笔记.txt',data:btoa('Reading test')}],950,420)");
  await tick();await c.dblclick(...await center('[data-book-block]'));await sleep(360);
  await click('[title=阅读排版]');
  check(results,'阅读器默认宋体',await run("document.querySelector('[title=阅读字体]').value==='song'"));
  await click('[title=阅读字体]');
  await click('[data-font=hei]');
  check(results,'阅读字体单独记忆，画布默认不变',await run("JSON.parse(localStorage.getItem('text-canvas.reader.settings')).font==='hei'&&localStorage.getItem('text-canvas.font')==='kai'"));
  await run("localStorage.removeItem('text-canvas.font');localStorage.removeItem('text-canvas.reader.settings')");
  check(results,'无运行异常',!errors.length,errors.join(','));
} finally {
  chrome.kill();
  if (!summarize(results)) process.exitCode=1;
}

import {launchChrome,connect,freshNavigate,sleep,check,summarize} from './cdp.mjs';
const results=[], chrome=await launchChrome();
try {
  const c=await connect(),err=[];
  const run=expr=>c.evaluate(expr);
  c.on('Runtime.exceptionThrown',e=>err.push(e.exceptionDetails.exception?.description?.slice(0,300)??e.exceptionDetails.text));
  c.on('Page.javascriptDialogOpening',()=>c.send('Page.handleJavaScriptDialog',{accept:true}));
  const find=async sel=>run(`(() => {
    const el=document.querySelector('${sel}');if(!el)return null;
    const r=el.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]
  })()`);
  const tap=async sel=>{
    const pt=await find(sel);
    if(!pt)throw Error(sel+' 未找到 '+await run('document.body.innerText.slice(0,280)'));
    await c.click(...pt);await sleep(125);
  };
  const key=async (k,m=0)=>{const code=k.length===1?'Key'+k.toUpperCase():k;
    await c.key('keyDown',k,code,m);await c.key('keyUp',k,code,m);await sleep(90)};
  const menu=()=>tap('.library-trigger');
  const state=expr=>run('(({title,blocks,viewport,icons})=>'+expr+')(window.__canvasStore.getState())');
  const ready=async()=>{for(let i=0;i<40;i++){if(await run("!!document.querySelector('.save-status.is-saved')"))return true; await sleep(90)}return false};
  const reload=async()=>{await c.send('Page.reload');await sleep(1400)};
  await freshNavigate(c,'http://localhost:5173/');
  check(results,'新画布没有画布查找或跳动文字',await run("!document.querySelector('.canvas-find-host') && !document.querySelector('.save-status').textContent"));
  await key('t');await c.click(192,175);await sleep(150);await c.type('第一张的灵感记录');await key('Escape');
  await run(`window.__dropFiles([{name:'封面.svg',data:btoa('<svg width="200" height="100" xmlns="http://www.w3.org/2000/svg"><rect width="200" height="100" rx="5" fill="#b6cfca"/><circle cx="57" cy="44" r="32" fill="#fff7e7"/><path d="M0 90L75 58L110 74L200 34V100H0Z" fill="#5f8d89"/></svg>')},{name:'阅读手记.txt',data:btoa('example reading')}],188,242)`);
  await sleep(350);
  await menu();await tap('.current .lib-actions');await tap('.library-actions button:first-child');
  await c.type('四月读书笔记');await tap('.library-row form button');await menu();
  check(results,'保存文本和附件并改名',await ready()&&await state("title==='四月读书笔记'&&blocks.length===3"));
  await tap('[aria-keyshortcuts="M"]');await c.click(119,173);await sleep(120);
  await key('m');await c.click(118,415);await sleep(100);
  await key('m');await c.click(353,419);await sleep(100);
  check(results,'默认壹贰叁并避让',await run(`(() => {
    const a=[...document.querySelectorAll('.marker-ruler button')];
    return a.map(x=>x.textContent).join('')==='壹贰叁'&&a[2].getBoundingClientRect().y-a[1].getBoundingClientRect().y>30;
  })()`));
  await c.dblclick(118,415);await sleep(120);
  await c.type('重点章节和附录');
  await key('Enter');
  check(results,'改名限制六个字且竖尺只显示一个字',await run("document.querySelectorAll('.marker-ruler button')[1]?.textContent==='重'&&document.querySelectorAll('.canvas-bookmark')[1].dataset.bookmark==='重点章节和附'"));
  await c.drag(353,419,318,111);await sleep(130);
  check(results,'拖动改变排序',await run("document.querySelector('.marker-ruler button').textContent==='叁'"));
  const top=(await find('.marker-ruler button'))[1];
  await c.wheel(720,345,0,-80);await sleep(200);
  check(results,'平移画布时竖尺同步',Math.abs((await find('.marker-ruler button'))[1]-top-80)<2);
  await ready();
  await reload();
  check(results,'重开画布恢复正文与视角',await state('title==="四月读书笔记"&&viewport.y===80&&icons.length===3')&&await run("document.body.innerText.includes('第一张的灵感记录')"));
  check(results,'重开图片可见',await run("document.querySelector('.asset-image img')?.naturalWidth===200"));
  await c.dblclick(...await find('.asset-book'));await sleep(300);
  check(results,'重开后附件可读',await run("document.querySelector('.reader-text')?.innerText.includes('example reading')"));
  await tap('[title="关闭阅读"]');
  await menu();await tap('.lib-new');
  check(results,'新建画布没有残留块或标记',await run("!document.querySelector('[data-block-id],.marker-rail,.canvas-bookmark')")&&await state('blocks.length===0'));
  await key('t');await c.click(220,230);await sleep(140);await c.type('新的思考');await key('Escape');
  await menu();await tap('.library-row:not(.current) .library-open');await sleep(150);
  check(results,'切回原画布没有串档',await state("title==='四月读书笔记'&&blocks.length===3")&&await run("document.querySelector('.asset-image img')?.naturalWidth===200"));
  await menu();await tap('.current .lib-actions');await tap('.library-actions button:nth-child(2)');
  check(results,'复制包含附件和标记',await state("title.endsWith('副本')&&icons.length===3")&&await run("!!document.querySelector('.asset-image img')"));
  await menu();await tap('.current .lib-actions');await tap('.library-actions button:last-child');
  check(results,'移入回收站并自动切换',await state("!title.endsWith('副本')"));
  await tap('.lib-more');await tap('.library-head .tool-btn');await tap('.library-line > .tool-btn');
  check(results,'恢复后回收站为空',await run("document.body.innerText.includes('回收站为空')"));
  await menu();await key('f',2);await c.type('副本');await sleep(120);
  check(results,'Ctrl+F 仅在文件列表过滤',await run("document.querySelectorAll('.library-row').length===1&&document.querySelector('.library-open').textContent.includes('副本')"));
  await tap('.library-open');await sleep(200);
  await tap('.marker-ruler button:nth-child(2)');
  const pt=await find('.canvas-bookmark.is-selected .bookmark-circle');
  check(results,'点击标记定位且保持倍率',Math.abs(pt[0]-await run('innerWidth/2'))<3&&await state("viewport.zoom===1"));
  await run("window.__canvasStore.getState().setViewport({x:0,y:80,zoom:1})");
  await ready();
  await menu();await sleep(250);
  await c.screenshot('tests/shots/local-library.png');
  await run(`window.__exported=null; HTMLAnchorElement.prototype.click=function(){window.__exported=fetch(this.href).then(r=>r.blob())}`);
  await tap('.library-footer button:nth-child(2)');
  const portable=await run(`(async()=>{for(let i=0;i<100&&!window.__exported;i++)await new Promise(r=>setTimeout(r,50));
    const {decodePortable}=await import('/src/storage/fallbackAdapter.ts');return (await decodePortable(await window.__exported)).assets.size})()`);
  check(results,'单文件包含全部附件',portable===2);
  await run(`window.__exported.then(blob=>{
    const dt=new DataTransfer();dt.items.add(new File([blob],'图文.canvas.zip'));
    const el=document.querySelector('.file-library input[type=file]');el.files=dt.files;
    el.dispatchEvent(new Event('change',{bubbles:true}));
  })`);
  await sleep(420);
  check(results,'导入副本还原图文与标记',await state("blocks.length===3&&icons.length===3")&&await run("document.querySelector('.asset-image img')?.naturalWidth===200"));
  // 将画布移出屏幕并放大，跳回时不应残留标记放置模式。
  await run('window.__canvasStore.getState().setViewport({x:-1600,y:-1800,zoom:1.8})');
  await sleep(120);
  check(results,'离屏标记贴边并避让',await run(`(() => {
    const a=[...document.querySelectorAll('.marker-ruler .above')].map(el=>el.getBoundingClientRect().top);
    return a.length===3 && a[0]>=72 && a[1]-a[0]>=33 && a[2]-a[1]>=33
  })()`));
  await key('m');await tap('.marker-ruler button');
  const center=await find('.canvas-bookmark.is-selected .bookmark-circle');
  check(results,'跳回离屏标记保留放大倍率并结束放置',Math.abs(center[0]-await run('innerWidth/2'))<3 && await state('viewport.zoom===1.8') && await run('!document.querySelector(".is-placing")'));

  // 使用本次无痕会话的浏览器私有目录，实际执行文件流写入、覆盖及读取，不接触用户目录。
  await run(`window.showDirectoryPicker=async()=>window.__testDir=await (await navigator.storage.getDirectory()).getDirectoryHandle('backup',{create:true})`);
  await tap('.save-status');
  await tap('.library-panel > button.tool-btn:nth-of-type(2)');
  await sleep(450);
  await key('Escape');await key('Escape');
  await key('m');await c.click(630,525);await sleep(1300);
  const saved=await run(`(async()=>{
    let dir=window.__testDir;
    const keys=[];for await (const name of dir.keys())keys.push(name);
    dir=await dir.getDirectoryHandle(keys.find(n=>n.endsWith('.canvas')));
    const name='canvas.json';
    const read=async n=>JSON.parse(await (await (await dir.getFileHandle(n)).getFile()).text());
    const original=await read(name+'.bak'),latest=await read(name);
    const assetDir=await dir.getDirectoryHandle('原件');
    const data=[];
    for(const block of latest.blocks)if(block.assetRef){
      const [,sub,name]=latest.package.assets[block.assetRef.path].path.split('/');
      const file=await (await (await assetDir.getDirectoryHandle(sub)).getFileHandle(name)).getFile();
      data.push(await file.text());
    }
    return [original.icons.length,latest.icons.length,data.some(t=>t.startsWith('<svg')),data.includes('example reading')];
  })()`);
  check(results,'备份目录写入两种附件和上一版画布',JSON.stringify(saved)==='[3,4,true,true]',JSON.stringify(saved));
  await run('void (window.__beforeLoad=document.querySelector(".asset-image img"))');
  await menu();await tap('.library-footer button:last-child');await sleep(350);
  check(results,'从备份目录重开图文和标记',await state('icons.length===4&&blocks.length===3') && await run("!window.__beforeLoad.isConnected&&document.querySelector('.asset-image img')?.naturalWidth===200"));
  await run("window.__canvasStore.getState().setViewport({x:0,y:80,zoom:1})");
  await sleep(180);
  await c.dblclick(...await find('.asset-book'));await sleep(300);
  check(results,'备份重开后文档可读',await run("document.querySelector('.reader-text')?.innerText.includes('example reading')"));
  check(results,'无浏览器错误',err.length===0,JSON.stringify(err).slice(0,300));
}finally{chrome.kill();if(!summarize(results))process.exitCode=1}

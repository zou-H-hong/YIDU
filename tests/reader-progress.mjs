import {launchChrome,connect,freshNavigate,sleep,check,summarize} from './cdp.mjs';

const chrome=await launchChrome(),results=[];
try{
  const c=await connect(),errors=[];
  c.on('Runtime.exceptionThrown',e=>errors.push(e.exceptionDetails.exception?.description||e.exceptionDetails.text));
  const run=expr=>c.evaluate(expr);
  const click=async selector=>{await run(`document.querySelector('${selector}').click()`);await sleep(180)};
  const verify=async (name,expr)=>check(results,name,!!await run(expr));
  const shortcut=async()=>{
    const [x,y]=await run("(()=>{const r=corner().getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()");
    await c.click(x,y);
    await c.mouse('mouseMoved',400,320);
    await sleep(240);
  };
  const quote=async i=>{await run(`document.querySelectorAll('.quote-jump')[${i}].click()`);await sleep(850)};
  const open=async()=>{await run("document.querySelector('[data-book-block]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");await sleep(450)};
  const setup=()=>run(`(()=>{
    window.st=window.__canvasStore.getState;
    window.sc=()=>document.querySelector('.txt-scroll');
    window.pct=()=>document.querySelector('.reader-progress-label')?.textContent;
    window.back=()=>document.querySelector('.reader-return');
    window.corner=()=>document.querySelector('.reader-shortcut');
    window.book=()=>st().blocks.find(b=>b.kind==='book');
  })()`);
  const url='http://localhost:5173/';
  await freshNavigate(c,url);
  await setup();
  await run(`(()=>{
    for(const [i,name] of ['山与河流.txt','湖泊笔记.md'].entries()){
      const text='第一章 河流\\n\\n'+Array.from({length:180},(_,n)=>'第'+(n+1)+'段，'+name+'。从上游的溪流到下游的平原，沿途有许多地方值得记录。').join('\\n\\n');
      const bookBlockId=st().addBookBlock(new Blob([text]),name,{x:650,y:160+i*390});
      const annotations=(i?[18]:[6,54]).map(n=>{
        const id='note-'+i+'-'+n,exact='第'+n+'段，'+name;
        const quoteBlockId=st().addQuoteBlock({quote:exact,bookBlockId,annotationId:id,source:{bookName:name}});
        return {id,type:'highlight',color:'#f3ddad',anchor:{exact,prefix:'',suffix:''},locator:{},quoteBlockId};
      });
      st().updateBookAnnotations(bookBlockId,annotations);
    }
  })()`);
  await sleep(300);
  await open();
  await verify('右下角图标常驻且不挡滚动条',`(()=>{
    const r=corner().getBoundingClientRect(),b=sc().getBoundingClientRect();
    return r.width<=32 && r.right<=b.left+sc().clientWidth && b.right-r.right<32 && b.bottom-r.bottom<16 &&
      corner().ariaDisabled==='true' && document.elementFromPoint(r.left+12,r.top+12).closest('button')===corner();
  })()`);
  await run('sc().scrollTop=(sc().scrollHeight-sc().clientHeight)*.76');
  await sleep(80);
  await verify('滚动立即更新进度','pct()==="76%"&&!back()');
  await run('window.original=sc().scrollTop');
  await run('sc().scrollTop-=30');
  await sleep(180);
  await verify('百分比相同，回滚一行也能返回',"pct()==='76%'&&corner().ariaDisabled==='false'");
  await run('sc().scrollTop=200');
  await sleep(450);
  await verify('手动回翻保留最远进度', "corner().ariaLabel.includes('76%')&&!back()");
  await shortcut();
  await verify('点角落图标返回原位置', "Math.abs(sc().scrollTop-original)<2&&corner().ariaDisabled==='true'");
  await click('[title=目录章节跳转]');
  await click('.toc-item');
  await verify('目录跳回开头后仍能返回', "sc().scrollTop===0&&corner().ariaLabel.includes('76%')");
  await shortcut();
  await verify('目录回查后回到之前一屏','Math.abs(sc().scrollTop-original)<2');
  await quote(0);
  await verify('回查旧引文时保留 76% 的进度和标记',`back().textContent.includes('76%')&&parseInt(pct())<10&&document.querySelector('.reader-progress-mark').style.left==='76%'`);
  await run('sc().scrollTop=1200');
  await sleep(440);
  await quote(1);
  await verify('连续查看第二条引用仍可回到最初进度',`back().textContent.includes('76%')&&parseInt(pct())>20&&book().position.endsWith(':76')`);
  await c.screenshot('tests/shots/reader-progress.png');
  await shortcut();
  await verify('原位置精确恢复',`!back()&&Math.abs(sc().scrollTop-original)<2&&pct()==='76%'`);
  await quote(2);
  await verify('查阅另一本书时提示原书名',`back().title.includes('山与河流')&&document.querySelector('.reader-title').title==='湖泊笔记.md'`);
  await shortcut();
  await sleep(350);
  await verify('跨文稿返回，原书的进度不变',`!back()&&Math.abs(sc().scrollTop-original)<2&&document.querySelector('.reader-title').title==='山与河流.txt'`);
  await quote(0);
  await click('[title=关闭阅读]');
  await open();
  await verify('回查时关书，重开仍回最新进度',"pct()==='76%'&&!back()");
  await quote(1);
  await run("sc().scrollTop=(sc().scrollHeight-sc().clientHeight)*.42");
  await sleep(150);
  await click('.reader-continue');
  await verify('选择从这里读后取消返回提示',"!back()&&pct()==='42%'");
  await sleep(900);
  await freshNavigate(c,url);
  await setup();
  await quote(0);
  await verify('刷新后直接打开引用，仍可返回 42%',"back()?.textContent.includes('42%')");
  await click('.reader-return');
  await click('[title=阅读排版]');
  await click('[title="2 栏"]');
  await click('.reader-mode button:last-child');
  await sleep(400);
  await run('window.left=sc().scrollLeft');
  await quote(0);
  await click('.reader-return');
  await verify('双栏翻页返回原来一屏','left>0&&sc().scrollLeft===left');
  await run(`(()=>{
    const r=sc().getBoundingClientRect();
    window.line=[...sc().querySelectorAll('p')].find(p=>[...p.getClientRects()].some(b=>
      b.left>=r.left&&b.left<r.left+r.width/2&&b.bottom>r.top+r.height*.35&&b.top<r.bottom)).textContent;
  })()`);
  await quote(1);
  await click('[title="1 栏"]');
  await click('[aria-label=增大字号]');
  await click('.reader-mode button:first-child');
  await click('.reader-return');
  await verify('回查时切换为单栏滚动并放大字号，返回后仍看到原段落',`(()=>{
    const r=[...sc().querySelectorAll('p')].find(p=>p.textContent===line).getBoundingClientRect();
    return r.top>=sc().getBoundingClientRect().top&&r.bottom<=innerHeight;
  })()`);
  check(results,'阅读过程无异常',!errors.length,errors.join(','));
}finally{chrome.kill();if(!summarize(results))process.exitCode=1}

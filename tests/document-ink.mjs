import {launchChrome,connect,freshNavigate,sleep,check,summarize} from './cdp.mjs';
const results=[],chrome=await launchChrome();
try{
  const c=await connect(),run=s=>c.evaluate(s),errors=[];
  const verify=async(name,expr)=>check(results,name,!!await run(expr));
  c.on('Runtime.exceptionThrown',e=>errors.push(e.exceptionDetails.exception?.description||e.exceptionDetails.text));
  await freshNavigate(c,'http://localhost:5173/');
  await run(`(async()=>{
    const {textDoc}=await import('/src/canvas/duplicate.ts');
    const {chooseAccent}=await import('/src/reader/documents.ts');
    window.palette=[];
    for(let i=0;i<24;i++)palette.push(chooseAccent(palette));
    window.st=__canvasStore.getState;
    window.q=s=>document.querySelector(s);
    const rows=[
      ['湖心亭看雪','雾凇沆砀，天与云与山与水，上下一白。','一片白色里，为什么偏要写一痕、一点、一芥？'],
      ['记承天寺夜游','庭下如积水空明，水中藻、荇交横，盖竹柏影也。','先让人看见水，最后才告诉我们那是月光。'],
      ['小石潭记','潭中鱼可百许头，皆若空游无所依。','写鱼像在空中游，让读者自己看出水有多清。']
    ];
    window.books=[];window.quotes=[];window.notes=[];
    window.edge=(a,b)=>st().addEdge({kind:'ai',directed:false,from:{target:{type:'block',side:'auto',blockId:a}},to:{target:{type:'block',side:'auto',blockId:b}}});
    for(const [i,[name,quote,note]] of rows.entries()){
      const y=112+i*180;
      const id=st().addBookBlock(new Blob([quote]),name+'.txt',{x:98,y});
      const excerpt=st().addQuoteBlock({bookBlockId:id,annotationId:'a'+i,quote,source:{bookName:name,pageLabel:'正文'}});
      st().updateBlock(excerpt,{pos:{x:500,y:y+10},size:{w:316,h:'auto'}});
      const text=st().addTextBlock({x:970,y:y-10},textDoc(note));
      st().updateBlock(text,{style:{font:'song',fontSize:18},size:{w:296,h:'auto'}});
      books.push(id);quotes.push(excerpt);notes.push(text);
      edge(excerpt,text);
    }
    window.accent=id=>st().getBlock(id).accent;
    window.inks=()=>[...document.querySelectorAll('.edge-interactive stop:first-child')].map(s=>s.getAttribute('stop-color'));
    st().setSelection({type:'none'});
  })()`);
  await sleep(600);
  await verify('首轮十二色不重复，用完整套后均衡复用',`new Set(palette.slice(0,12)).size===12&&new Set(palette.slice(12)).size===12`);
  await verify('文档、摘录与 AI 端点颜色一致',`inks().length===3&&books.every((b,i)=>inks()[i]===accent(b)&&q('[id="source-'+quotes[i]+'"] stop').getAttribute('stop-color')===accent(b))`);
  await verify('来源线与 AI 连线仍分层',`document.querySelectorAll('[data-source-link]').length===3&&document.querySelectorAll('[data-edge-kind=ai]').length===3`);
  await c.screenshot('tests/shots/document-ink.png');
  await run("st().setSelection({type:'block',blockIds:[books[0]]})");await sleep(150);
  const [x,y]=await run(`(()=>{const r=q('[data-port-block="'+books[0]+'"][data-port-side="bottom"]').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
  await c.drag(x,y,390,268,10);await sleep(300);
  await verify('文档直接拉出提问时已带文档颜色',`q('.branch-wire stop')?.getAttribute('stop-color')===accent(books[0])`);
  await c.key('keyDown','Escape','Escape');await c.key('keyUp','Escape','Escape');await sleep(200);
  await run(`(()=>{
    const follow=st().addTextBlock({x:1410,y:80});
    const end=st().addTextBlock({x:1820,y:80});
    window.follow=follow;window.end=end;
    edge(books[0],follow);edge(notes[0],follow);edge(follow,end);
    st().updateBlock(books[0],{accent:'#927e57'});
    st().setSelection({type:'none'});
  })()`);await sleep(240);
  await verify('旧文档颜色、同源多条线和二次延伸同步',`inks()[0]==='#927e57'&&inks().slice(3).length===3&&inks().slice(3).every(ink=>ink==='#927e57')`);
  await run('edge(books[1],follow);edge(end,follow)');await sleep(200);
  await verify('多文档汇合和循环不误归属单一来源',`inks()[5]==='var(--link-start)'&&inks()[6]===accent(books[1])&&inks()[7]==='var(--link-start)'`);
  const before=await run('JSON.stringify(inks())');await sleep(800);await c.send('Page.reload');await sleep(1800);
  check(results,'重开文档颜色和来源链条不变',before===await run(`JSON.stringify([...document.querySelectorAll('.edge-interactive stop:first-child')].map(s=>s.getAttribute('stop-color')))`));
  check(results,'无运行异常',!errors.length,JSON.stringify(errors));
}finally{chrome.kill();if(!summarize(results))process.exitCode=1}

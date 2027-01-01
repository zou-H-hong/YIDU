import {launchChrome,connect,freshNavigate,sleep} from './cdp.mjs';
const chrome=await launchChrome(),errors=[];
try{
  const c=await connect(),run=s=>c.evaluate(s);
  c.on('Runtime.exceptionThrown',e=>errors.push(e.exceptionDetails.exception?.description??e.exceptionDetails.text));
  await freshNavigate(c,'http://localhost:5173/');
  async function check(name,expr){
    for(let i=0;i<42;i++){
      if(await run('!!('+expr+')')){console.log('PASS',name);return}
      await sleep(100);
    }
    console.log(await run('window.st&&[current().active,kb.HOME,st().title,st().groups.map(g=>g.name),state().rows.length]'));
    throw Error(name+' '+JSON.stringify(errors)+' '+await run('document.body.innerText.slice(0,750)'));
  }
  const click=async sel=>{
    const pos=await run(`(()=>{const b=document.querySelector('${sel}');if(!b)return null;b.scrollIntoView({block:'nearest'});const r=b.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
    if(!pos)throw Error('未找到 '+sel+' '+await run('document.body.innerText.slice(0,500)'));
    await c.click(...pos);await sleep(230);
  };
  const press=async label=>{
    if(!await run(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.offsetWidth&&b.innerText.trim()==='${label}');b?.click();return !!b})()`))
      throw Error('未找到 '+label+' '+await run('document.body.innerText.slice(0,600)'));
    await sleep(250);
  };
  await check('应用挂载','window.__canvasStore');
  await run(`(async()=>{
    window.st=window.__canvasStore.getState;
    const module=path=>import(performance.getEntriesByType('resource').find(r=>r.name.split('?')[0].endsWith(path))?.name??path);
    window.lib=await module('/src/storage/useAutosave.ts');
    window.kb=await module('/src/knowledge/library.ts');
    window.state=kb.useKB.getState;window.current=lib.useLibrary.getState;
    window.q=s=>document.querySelector(s);
    window.source=current().active;
    const {textDoc}=await import('/src/canvas/duplicate.ts');
    window.note=st().addTextBlock({x:100,y:120},textDoc('先独立判断，再看别人的解释'));
    window.other=st().addTextBlock({x:520,y:150},textDoc('不应该发送这段未引用的文字'));
    st().setSelection({type:'block',blockIds:[note]});
    await lib.renameCanvas(source,'读书笔记');
    const svc=await module('/src/ai/services.ts');
    const cfg=svc.emptySettings(),serv=svc.makeService(svc.presets.find(p=>p.id==='compat'));
    serv.baseUrl='https://example.invalid/v1';serv.chatModel='test';serv.apiKey='mock';
    serv.models=[{id:'test',kind:'chat',vision:false}];cfg.services.push(serv);cfg.chatId=serv.id;svc.saveSettings(cfg);
    const real=fetch;window.calls=[];
    window.fetch=async(u,o)=>{if(!String(u).startsWith(serv.baseUrl))return real(u,o);
      calls.push(o.body);
      return Response.json({choices:[{message:{content:'## 卡尼曼\\n一个人物。\\n## 勒庞\\n另一个人物。'}}]});
    };
  })()`);
  await press('收入知识库');await press('我的认知');await click('.kb-panel .kb-primary');
  await check('不离开当前画布收录认知',"current().active===source&&state().rows.some(r=>r.kind==='insight')");
  await click('.library-trigger');await click('.kb-menu button:first-child');
  await check('置顶入口打开独立知识画布',"current().active===kb.HOME&&st().groups[0]?.name==='我的认知'");
  await run("window.card=st().blocks[0].id;st().updateBlock(card,{pos:{x:155,y:475}});st().setSelection({type:'block',blockIds:[card]})");
  await press('查看出处');await c.screenshot('tests/shots/knowledge-browser.png');await click('.kb-source');
  await check('知识卡跳回原始笔记','current().active===source&&st().selection.blockIds?.[0]===note');
  await run("kb.rebuild(true)");
  await click('.top-bar [aria-label="AI 侧栏"]');await click('[aria-label="浏览知识库"]');
  await press('引用到提问');await check('跨画布引用进入提问栏',"q('.ai-sidebar .ref-chip')?.innerText.includes('先独立判断')");
  await click('.ai-sidebar textarea');await c.type('整理人物卡');await click('.ai-sidebar .composer-send');
  await check('只发送用户引用的卡片',"calls.length===1&&calls[0].includes('先独立判断')&&!calls[0].includes('不应该发送')");
  await check('自动按二级标题拆分人物卡',"state().rows.filter(r=>r.kind==='people').length===2");
  await click('.ai-sidebar textarea');await c.type('搜索知识库 卡尼曼');await click('.ai-sidebar .composer-send');
  await check('侧栏本地检索不会调用模型',"q('.kb-title')?.innerText==='卡尼曼'&&calls.length===1");
  await click('[aria-label="关闭知识库面板"]');
  await click('.ai-sidebar textarea');await c.type('把刚才讨论的内容整理成一张认知卡片');await click('.ai-sidebar .composer-send');
  await check('认知卡片先预览，不自动保存',"state().panel==='collect'&&state().kind==='insight'&&calls.length===1");
  await click('[aria-label="关闭知识库面板"]');
  await click('.ai-sidebar textarea');await c.type('看看我以前有没有读到过类似的观点');await click('.ai-sidebar .composer-send');
  await check('本地按共同词组找历史内容，无需模型',"state().similar&&q('.kb-title')&&calls.length===1");
  await click('[aria-label="关闭知识库面板"]');
  await run('kb.openHome()');
  await check('旧布局保留，新增人物同组',"st().groups.some(g=>g.name==='人物'&&g.blockIds.length===2)&&st().getBlock(card)?.pos.y===475");
  await run(`(async()=>{
    const data={text:'卡尼曼\\n另一段内容',sources:[{canvas:source,title:'读书笔记',block:other,label:'笔记'}]};
    await kb.saveCards([data],'people',kb.HOME);
    await kb.saveCards([data],'concept',kb.HOME);
    const person=st().blocks.find(b=>b.knowledge.kind==='people');
    st().setSelection({type:'block',blockIds:[person.id]});
  })()`);
  await check('同类补充出处、异类分组、选中显示共同来源线',"st().blocks.length===4&&st().groups.length===3&&q('.kb-links')");
  await c.screenshot('tests/shots/knowledge.png');
  await click('.kb-bar [aria-label="知识库设置"]');
  await c.screenshot('tests/shots/knowledge-settings.png');
  await run("q('[aria-label=共同来源连线]').value='none';q('[aria-label=共同来源连线]').dispatchEvent(new Event('change',{bubbles:true}))");
  await check('隐藏自动连线',"!q('.kb-links')");
  await click('[aria-label="关闭知识库面板"]');
  await run("st().setSelection({type:'group',groupId:st().groups.find(g=>g.knowledge==='people').id})");
  await press('移动到…');await click('[aria-label="新画布名称"]');await c.type('人物研究');await press('确认移动');
  await check('成组移动到新画布且保留来源',"st().title==='人物研究'&&st().blocks.length===2&&st().blocks[0].knowledge.sources.length>=2&&st().groups[0].name==='人物'");
  await run('kb.openHome()');
  await check('整理不会补回已经移走的卡片',"current().active===kb.HOME&&st().blocks.length===2");
  await run(`(async()=>{
    const data={text:'卡尼曼',sources:[{canvas:source,title:'读书笔记',block:note,label:'笔记'}]};
    const old=state().rows.find(r=>r.kind==='people'&&r.text.startsWith('卡尼曼'));
    window.moved=old.canvas;
    window.person=old.block;
    await kb.saveCards([data],'people',kb.HOME);
  })()`);
  await check('跨画布补充同名卡片来源，旧链接仍能找到新位置',
    "kb.resolveRef(kb.HOME,person)?.canvas===moved&&kb.resolveRef(kb.HOME,person).sources.some(s=>s.block===note)&&st().blocks.length===2");
  await run("kb.configure({excluded:[source]});kb.rebuild(true)");
  await check('排除指定来源后搜索不再返回原材料',"!state().rows.some(r=>r.canvas===source)");
  await c.send('Page.reload');await sleep(1800);
  await check('刷新恢复布局和设置',"window.__canvasStore.getState().blocks.length===2&&JSON.parse(localStorage.getItem('text-canvas.knowledge.v1')).lines==='none'");
  if(errors.length)throw Error(JSON.stringify(errors));
}finally{chrome.kill()}

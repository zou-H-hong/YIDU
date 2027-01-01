import {launchChrome,connect,freshNavigate,sleep,check,summarize} from './cdp.mjs';
const results=[],chrome=await launchChrome(),errors=[];
try{
  const c=await connect(),run=s=>c.evaluate(s);
  c.on('Runtime.exceptionThrown',e=>errors.push(e.exceptionDetails.exception?.description??e.exceptionDetails.text));
  const verify=async(name,expr)=>check(results,name,!!await run(expr));
  const click=async selector=>{
    const xy=await run(`(()=>{const el=document.querySelector('${selector}');if(!el)throw Error('${selector}');el.scrollIntoView({block:'nearest'});const r=el.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
    await c.click(...xy);await sleep(170);
  };
  const set=async (sel,v)=>{await run(`(()=>{const s=document.querySelector('${sel}');s.value='${v}';s.dispatchEvent(new Event('change',{bubbles:true}))})()`);await sleep(160)};
  const wait=async test=>{for(let i=0;i<65;i++){if(await run(test))return true;await sleep(100)}return false};
  const url='http://localhost:5173/';
  await freshNavigate(c,url);
  await run(`(async()=>{
    window.st=window.__canvasStore.getState;
    window.svc=await import('/src/ai/services.ts');
    const cfg=svc.emptySettings(),s=svc.makeService(svc.presets.find(p=>p.id==='compat'));
    s.baseUrl='https://example.invalid/v1';s.apiKey='mock-companion';
    s.chatModel='local-text';s.models=[{id:'local-text',kind:'chat',vision:false},{id:'read-vision',kind:'chat',vision:true}];
    cfg.services.push(s);cfg.chatId=s.id;svc.saveSettings(cfg);
    const {textDoc}=await import('/src/canvas/duplicate.ts');
    window.book=st().addBookBlock(new Blob(['第一章 复习。通过提取练习可以增强记忆，实践中应当留出复习间隔。']),'记忆方法.txt',{x:165,y:200});
    window.note=st().addTextBlock({x:540,y:210},textDoc('怎样形成记忆？'));
    st().addTextBlock({x:150,y:520},textDoc('这是旁边的私人笔记不应发送'));
    window.circle=st().addIcon({kind:'custom',pos:{x:120,y:156},mark:{shape:'ellipse',w:306,h:190,style:{color:'#c40000',width:4}}});
    window.line=st().addEdge({kind:'annot',from:{target:{type:'point',pos:{x:355,y:185}}},to:{target:{type:'point',pos:{x:555,y:200}}},directed:true,style:{color:'#1657bd',width:3}});
    window.calls=[];
    const real=fetch;
    window.fetch=async(url,o)=>{
      if(!String(url).startsWith('https://example.invalid'))return real(url,o);
      const body=JSON.parse(o.body);calls.push(body);
      const content=JSON.stringify({kind:'cycle',labels:['提取','巩固','复习'],memory:'想起来，再加固。',explanation:'从记忆中主动提取，能够帮助巩固。'});
      return Response.json({choices:[{message:{content}}]});
    };
  })()`);
  await sleep(300);
  await verify('保留全览并移除复位视口',"!document.querySelector('[title=复位视口]')&&!!document.querySelector('.top-bar [aria-label=全览]')");
  await click('.top-bar [title*="侧边栏"]');
  await click('.ai-sidebar [title="AI 接入设置"]');await click('[data-prompts]');
  await set('[aria-label="编辑共读方式"]','diagram');
  await run("document.querySelector('.prompt-editor').select()");await c.type('用我自己的方式帮助记忆');await sleep(110);
  await click('.service-save');
  await verify('仅在设置里编辑并持久化共读提示词',"svc.loadSettings().prompts.diagram.includes('我自己的')&&!document.body.innerText.includes('我自己的')");
  await click('.ai-sidebar .reference-button');await click('.pick-canvas');
  await c.drag(84,115,892,385);await sleep(295);
  await verify('框选原文、文字、圈和连线', "document.querySelectorAll('.ai-sidebar .ai-composer .ref-chip').length===4&&document.querySelectorAll('.visual-chip').length===2");
  await verify('共读方式收进自然提问', "!document.querySelector('.reading-tool')");
  await click('.ai-sidebar textarea');await c.type('用图解讲解圈内的复习方法');await click('.ai-sidebar .composer-send');
  await verify('文字模型被拦截，不发送任何请求',"!!document.querySelector('.vision-warning[open]')&&!calls.length");
  await c.screenshot('tests/shots/vision-warning.png');
  await click('.vision-warning button');
  await verify('返回后保留草稿、共读方式和引用',"document.querySelector('.ai-sidebar textarea').value.includes('讲解')&&document.querySelector('.ai-sidebar textarea').value.includes('图解')&&document.querySelectorAll('.visual-chip').length===2");
  await set('.ai-sidebar .composer-model',await run("document.querySelector('.ai-sidebar .composer-model').options[1].value"));
  await click('.ai-sidebar .composer-send');
  check(results,'侧栏生成不添加画布块和标记',await wait("calls.length===1&&st().sidebarAnswers.length===1&&st().blocks.length===3&&st().icons.length===1&&st().edges.length===1"));
  await verify('发送选区图与检索原文，不带未选文字',`(()=>{const [text,img]=calls[0].messages[0].content;return text.text.includes('复习间隔')&&text.text.includes('我自己的')&&!text.text.includes('旁边的私人')&&img.image_url.url.startsWith('data:image/png;base64,')})()`);
  await verify('提交后恢复直接回答且图解有效', "document.querySelector('.ai-sidebar textarea').value===''&&document.querySelector('.ai-reply .concept-figure img')?.naturalWidth>0");
  await c.screenshot('tests/shots/companion-answer.png');
  await click('.ai-sidebar [title="AI 接入设置"]');await click('[data-prompts]');await set('[aria-label="编辑共读方式"]','diagram');
  await c.screenshot('tests/shots/prompt-editor.png');
  await click('[data-reset-prompt]');await click('.service-save');
  await verify('恢复默认提示词',"!svc.loadSettings().prompts.diagram");
  await verify('纯文字模型可接收图解任务',`(async()=>{
    const {chat}=await import('/src/ai/aiClient.ts');
    const {parseDiagram}=await import('/src/ai/diagram.ts');
    const {instructions}=await import('/src/ai/readingTools.tsx');
    const result=await chat(instructions('diagram',svc.loadSettings()));
    return typeof calls.at(-1).messages[0].content==='string'&&calls.at(-1).messages[0].content.includes('labels')&&parseDiagram(result).diagram.labels.length===3;
  })()`);
  await verify('SVG 限制为本地模板且非结构化回答保留',`(async()=>{
    const {diagramSvg,parseDiagram}=await import('/src/ai/diagram.ts');
    return parseDiagram('观察 → 记录 → 回忆').diagram?.labels.length===3&&parseDiagram('普通文字').body==='普通文字'&&!diagramSvg({kind:'chain',labels:['<script>','文本']})&&['chain','tree','contrast','cycle'].every(kind=>{
      const svg=diagramSvg({kind,labels:['起点','结果']});
      return !!svg&&!new DOMParser().parseFromString(svg,'image/svg+xml').querySelector('parsererror');
    });
  })()`);
  await run("(async()=>await (await import('/src/storage/useAutosave.ts')).saveNow())()");
  await freshNavigate(c,url);
  await run('window.st=window.__canvasStore.getState');
  if(!await run("!!document.querySelector('.ai-sidebar')"))await click('.top-bar [title*="侧边栏"]');
  await verify('重开后保留侧栏记录及图解',"st().sidebarAnswers.length===1&&st().blocks.length===3&&!!document.querySelector('.pin-answer')");
  await click('.pin-answer');
  await verify('手动放置后只显示一条，带图、位置、标记、来源连线', "st().blocks.length===4&&st().edges.length===2&&st().blocks.at(-1).generation.bookmark.number===1&&document.querySelectorAll('.ai-reply').length===1&&document.querySelector('[data-ai-answer] .concept-figure img')?.naturalWidth>0&&!!document.querySelector('.locate-answer')");
  await c.screenshot('tests/shots/companion-pinned.png');
  await verify('导出总稿、独立SVG和双向链接均有保留',`(async()=>{
    const {packageFiles}=await import('/src/storage/package.ts');
    const {liveSnapshot}=await import('/src/storage/library.ts');
    const files=await packageFiles(liveSnapshot(st().toCanvasFile()));
    return [...files.keys()].filter(p=>p.startsWith('AI回答/')).length===1&&[...files.keys()].some(p=>p.endsWith('.svg'))&&files.get('总稿.md').includes('图解/')&&[...files].find(([p])=>p.startsWith('AI回答/'))[1].includes('../图解/');
  })()`);
  await verify('放到画布后磁盘仅存一份', "st().toCanvasFile().sidebarAnswers.length===0");
  await run("(async()=>await (await import('/src/storage/useAutosave.ts')).saveNow())()");
  await freshNavigate(c,url);
  await run("window.st=window.__canvasStore.getState;st().removeBlock(st().blocks.find(b=>b.generation).id)");
  if(!await run("!!document.querySelector('.ai-sidebar')"))await click('.top-bar [title*="侧边栏"]');
  check(results,'重开后移除卡片仍可在侧栏继续查看',await wait("!!document.querySelector('.pin-answer')&&st().toCanvasFile().sidebarAnswers.length===1"));
  check(results,'无脚本异常',!errors.length,JSON.stringify(errors));
}finally{chrome.kill();if(!summarize(results))process.exitCode=1}

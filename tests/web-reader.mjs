import {launchChrome,connect,freshNavigate,sleep,check,summarize} from './cdp.mjs';
const chrome=await launchChrome(),results=[];
const timer=setTimeout(()=>{chrome.kill();process.exit(2)},110000);
try{
 const c=await connect(),errors=[];
 c.on('Runtime.exceptionThrown',e=>errors.push(e.exceptionDetails.exception?.description||e.exceptionDetails.text));
 const run=s=>c.evaluate(s);
 const verify=async(name,s)=>check(results,name,!!await run(s));
 const click=async s=>{await run('document.querySelector('+JSON.stringify(s)+').click()');await sleep(200)};
 const wait=async expr=>{for(let i=0;i<70;i++){if(await run(expr))return true;await sleep(100)}return false};
 const url='http://localhost:5173/';
 await c.send('Page.addScriptToEvaluateOnNewDocument',{source:`window.queryLocalFonts=async()=>[{family:"Arial",style:"Regular"},{family:"Arial",style:"Bold"}]`});
 await freshNavigate(c,url);
 await run(`(()=>{
   window.state=window.__canvasStore.getState;window.downloads=[];
   const original=window.fetch;
   window.fetch=async(url,opts)=>{
     if(url!=='/__canvas/read-web')return original(url,opts);
     const req=JSON.parse(opts.body);downloads.push(req.url);
     if(req.image)return Response.json({data:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='});
     return Response.json({url:req.url,html:'<title>阅读与记录</title><article><h1>阅读与记录</h1><p>如果你读了一篇好文章，合上书试着复述，再对照原文去找遗漏的细节。</p><h2>记录方法</h2><p>检验阅读效果的方式，是用自己的话写下来。把有趣的例子放回上下文，做一张可以独立阅读的卡片。</p><img src="/picture.png"><p>这里是一个足够长的段落，可以用来检查中文页面有没有被正确保存。</p><p><a href="chapter">延伸阅读</a></p></article>'});
   };
   const data=new DataTransfer();data.setData('text/plain','https://example.org/article');
   document.body.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
 })()`);
 await sleep(300);
 const saved=await wait("state().blocks.some(b=>b.format==='web'&&!b.web.linkOnly)");
 await verify('粘贴链接自动下载，无确认弹窗',"!document.querySelector('.web-import')&&downloads.length>0");
 check(results,'网页保存为本地文档',saved,await run("document.querySelector('.web-import')?.innerText||''"));
 if(!saved)throw Error('未保存');
 await verify('获取正文图片',"downloads.includes('https://example.org/picture.png')");
 await sleep(1250);
 await freshNavigate(c,url);
 await run(`(async()=>{
   window.state=window.__canvasStore.getState;
   window.web=state().blocks.find(b=>b.format==='web');
   document.querySelector('[data-book-block]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));
 })()`);
 check(results,'刷新后离线读取原文及插图',await wait("document.querySelector('.reader-text')?.textContent.includes('检验阅读')&&document.querySelector('.reader-picture')?.naturalWidth>0"));
 await verify('原网址和页内链接保留',"document.querySelector('.web-source a').href==='https://example.org/article'&&document.querySelector('.reader-text').textContent.includes('https://example.org/chapter')");
 await verify('网页可本地检索',`(async()=>{const {documentIndex}=await import('/src/reader/libraryIndex.ts');return (await documentIndex(web).search({query:'检验阅读',exact:true,limit:3})).length>0})()`);
 await click('[title=阅读排版]');
 await click('[aria-label=增大字号]');
 await run(`(()=>{const el=document.querySelector('[aria-label=行距]');el.value='2';el.dispatchEvent(new Event('change',{bubbles:true}))})()`);
 await sleep(160);
 await verify('正文实际字号 20px 和行高 40px',`(()=>{const s=getComputedStyle(document.querySelectorAll('.reader-para')[1]);return s.fontSize==='20px'&&s.lineHeight==='40px'})()`);
 const openFonts=async()=>click('[title=阅读字体]');
 await run("window.fontStart=performance.now()");
 await openFonts();
 await verify('常用字体排序',"[...document.querySelectorAll('.font-grid button')].slice(0,3).map(el=>el.dataset.font).join()==='song,hei,wenkai'");
 await verify('开源字体 9 款，三类各 3 款',`document.querySelectorAll('.font-grid button').length===9&&[...document.querySelectorAll('.font-groups button')].map(b=>b.textContent).join()==='全部(9),宋体(3),楷体(3),黑圆(3)'`);
 await run("document.fonts.ready.then(()=>true)");
 await sleep(300);
 await c.screenshot('tests/shots/reader-font-library.png');
 await verify('每款字体的预览均加载了对应字形',`(async()=>{
   const names=await Promise.all([...document.querySelectorAll('.font-grid button')].map(async el=>{
     const face=getComputedStyle(el).fontFamily;
     const loaded=await document.fonts.load('18px '+face,el.textContent).catch(()=>[]);
     return loaded.some(f=>face.includes(f.family));
   }));return names.length===9&&names.every(Boolean);
 })()`);
 await verify('仅浏览时加载预览，不拉取新增字体正文', "!performance.getEntriesByType('resource').some(e=>e.startTime>=fontStart&&e.name.includes('/fonts/reader/')&&!e.name.includes('-preview.'))");
 await click('.font-groups button:nth-child(3)');
 await verify('切到楷体仅显示三种楷书，当前阅读字体未变',"[...document.querySelectorAll('.font-grid button')].map(el=>el.dataset.font).join()==='wenkai,kai,ma'&&document.querySelector('.font-opener').value==='song'");
 await click('[data-font=wenkai]');
 await verify('霞鹜文楷仅显示三个真实字重',"[...document.querySelectorAll('[aria-label=字重] option')].map(el=>el.value).join()==='300,400,500'");
 await verify('霞鹜文楷三个字重均可加载',`(async()=>{
   for(const weight of [300,400,500]){
     const faces=await document.fonts.load(weight+' 20px Reader-wenkai','阅读').catch(()=>[]);
     if(!faces.some(f=>f.weight===String(weight)&&f.status==='loaded'))return false;
   }
   return true;
 })()`);
 await click('[title=夜黑]');
 await c.send('Emulation.setDeviceMetricsOverride',{width:343,height:665,mobile:false,deviceScaleFactor:1});
 await openFonts();
 await verify('窄屏三列能完整显示字体名，已选字体高亮', `document.querySelector('[data-font=wenkai]').ariaPressed==='true'&&[...document.querySelectorAll('.font-grid button')].every(el=>el.scrollWidth<=el.clientWidth)`);
 await c.screenshot('tests/shots/reader-font-night.png');
 await c.key('keyDown','Escape','Escape');await c.key('keyUp','Escape','Escape');await sleep(150);
 await verify('Esc 只收起字体面板', "!document.querySelector('.reader-font-dialog[open]')&&!!document.querySelector('.reader-panel')");
 await c.send('Emulation.clearDeviceMetricsOverride');
 await click('[title=纸白]');
 for(const id of ['wenkai','ma','jin','huo','duan','round','kai']){
   if(id!=='wenkai'){await openFonts();await click('[data-font='+id+']')}
   await verify(id+' 实际加载正文字体',`(async()=>{
     const p=document.querySelectorAll('.reader-para')[1],font=getComputedStyle(p).fontFamily;
     const faces=await document.fonts.load('20px '+font,p.textContent).catch(()=>[]);
     return faces.some(f=>f.family==='Reader-${id}'&&f.status==='loaded')
   })()`);
 }
 await openFonts();
 await click('.font-local');
 await click('.font-actions button');
 await click('.font-families button');
 await verify('选择电脑已安装字体后正文生效，字重按需出现', "getComputedStyle(document.querySelector('.reader-para')).fontFamily.includes('Arial')&&document.querySelector('[aria-label=字重]').options.length===2");
 await openFonts();
 await click('.font-remove');
 await run(`(async()=>{
   const file=new File([await (await fetch('/fonts/reader/ma.woff2')).blob()],'本地测试.woff2');
   const dt=new DataTransfer();dt.items.add(file);
   const input=document.querySelector('.font-actions input');input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));
 })()`);
 const ready="!!document.querySelector('.reader-para')&&[...document.fonts].some(f=>f.family.startsWith('user-')&&f.status==='loaded'&&getComputedStyle(document.querySelector('.reader-para')).fontFamily.includes(f.family))";
 check(results,'导入真实 WOFF 文件并应用',await wait(ready));
 await freshNavigate(c,url);
 await run("document.querySelector('[data-book-block]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))");
 check(results,'刷新后本地字体自动恢复',await wait(ready));
 await click('[title=阅读排版]');
 await openFonts();
 await verify('电脑字体弹窗居中', "Math.abs(document.querySelector('.reader-font-dialog').getBoundingClientRect().x*2+document.querySelector('.reader-font-dialog').offsetWidth-innerWidth)<2");
 await c.screenshot('tests/shots/local-font.png');
 await click('.font-remove');
 await click('[aria-label=关闭字体管理]');
 await verify('移除后回退宋体', "document.querySelector('[title=阅读字体]').value==='song'&&!document.querySelector('.font-remove')");
 await click('[title=阅读排版]');
 await verify('排版区可收起，正文仍在',"!document.querySelector('.reader-settings-bar')&&!!document.querySelector('.reader-text')");
 await click('.top-bar [title*=侧边栏]');
 await click('.reader-head [aria-label=左右换位]');
 await verify('阅读器换到右侧，AI 换到左侧',`document.querySelector('.reader-panel').getBoundingClientRect().right===innerWidth&&document.querySelector('.ai-sidebar').getBoundingClientRect().left===0`);
 await verify('两个工具条都位于剩余画布中央',`(()=>{const rect=s=>document.querySelector(s).getBoundingClientRect(),l=rect('.ai-sidebar').right,r=rect('.reader-panel').left;return ['.canvas-dock','.inline-question'].every(s=>{const b=rect(s);return b.left>=l&&b.right<=r&&Math.abs(b.left+b.right-l-r)<3})})()`);
 await verify('双侧栏时顶栏仍为一行',"document.querySelector('.top-bar').offsetHeight<48");
 await c.screenshot('tests/shots/web-reader.png');
 const border=await run("document.querySelector('.reader-panel').getBoundingClientRect().left");
 await c.drag(border,300,border+50,300);await sleep(250);
 await verify('换边后向右拖动缩窄阅读器',"document.querySelector('.reader-panel').getBoundingClientRect().left>"+(border+40));
 await click('.ai-sidebar [aria-label=左右换位]');
 await verify('AI 侧栏可恢复原位',"document.querySelector('.reader-panel').getBoundingClientRect().left===0");
 await verify('本地 HTML 保留正文、标题和内嵌图片，排除脚本内容',`(async()=>{
    const {captureWeb}=await import('/src/reader/webArticle.ts');
    const file=new File(['<title>本地文章</title><article><h2>测试小节</h2><p>这是一段完整的本地文字，用来确认文件内容和章节完整。</p><script>不应出现</script><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="></article>'],'article.html');
    const article=await captureWeb('',file,'',new AbortController().signal,()=>{});
    return article.text.includes('完整的本地文字')&&article.headings.some(h=>h.title==='测试小节')&&!article.text.includes('不应出现')&&Object.keys(article.pictures).length===1;
 })()`);
 check(results,'无脚本异常',!errors.length,JSON.stringify(errors).slice(0,240));
}finally{clearTimeout(timer);chrome.kill();if(!summarize(results))process.exitCode=1}

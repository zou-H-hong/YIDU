import {launchChrome,connect,freshNavigate,sleep,check,summarize} from './cdp.mjs';
import JSZip from 'jszip';
const chrome=await launchChrome(),results=[],errors=[];
try{
  const c=await connect(),run=s=>c.evaluate(s);
  c.on('Runtime.exceptionThrown',e=>errors.push(e.exceptionDetails.exception?.description??e.exceptionDetails.text));
  const verify=async (name,s)=>check(results,name,!!await run(s));
  const wait=async test=>{for(let i=0;i<80;i++){if(await run(test))return true;await sleep(100)}return false};
  await freshNavigate(c,'http://localhost:5173/');
  await run(`(async()=>{
    window.st=window.__canvasStore.getState;
    const original=window.fetch;
    window.calls=[];window.sent=[];
    localStorage.setItem('text-canvas.ai.settings',JSON.stringify({apiKey:'mock-key',baseUrl:'https://example.invalid/v1',chatModel:'deepseek-flash'}));
    window.fetch=async(url,opts)=>{
      if(String(url).startsWith('https://example.invalid')){
        sent.push(JSON.parse(opts.body).messages[0].content);
        return Response.json({choices:[{message:{content:'这里是模型作出的回答。'}}]});
      }
      if(url!=='/__canvas/read-web')return original(url,opts);
      calls.push(JSON.parse(opts.body).url);
      return Response.json({error:'拒绝读取'},{status:403});
    };
    window.paste=(url,html)=>{
      const clip=new DataTransfer();
      clip.setData('text/plain',url);
      if(html)clip.setData('text/html',html);
      document.body.dispatchEvent(new ClipboardEvent('paste',{clipboardData:clip,bubbles:true,cancelable:true}));
    };
    paste('https://example.org/clip','<article><h1>摘录标题</h1><p>这段内容仅来自粘贴的正文，可以选中文字提问。</p><p>另一段不该发给模型的内容。</p><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="></article>');
  })()`);
  check(results,'远程拒绝时保留粘贴图文',await wait("st().blocks[0]?.web?.savedAt>0"));
  await run("window.article=st().blocks[0];paste('https://example.org/clip');paste('https://example.org/denied')");
  check(results,'仅链接抓取失败只显示角标',await wait("document.querySelector('.web-badge')?.innerText==='!'&&!document.querySelector('dialog[open]')"));
  await verify('重复链接不重复请求', "st().blocks.length===2&&calls.length===2");
  await run("(async()=>{(await import('/src/reader/readerStore.ts')).useReaderStore.getState().openBook(article.id)})()");
  check(results,'离线预览图片',await wait("document.querySelector('.reader-picture')?.naturalWidth>0"));
  await run(`(()=>{
    const el=[...document.querySelectorAll('.reader-para [data-off]')].find(p=>p.textContent.includes('粘贴的正文'));
    const r=document.createRange();r.setStart(el.firstChild,0);r.setEnd(el.firstChild,12);
    window.getSelection().removeAllRanges();window.getSelection().addRange(r);
    el.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));
  })()`);
  check(results,'网页选文工具可提问',await wait("!!document.querySelector('.reader-ask')"));
  await run("document.querySelector('.reader-ask').click()");
  await sleep(220);
  await verify('草稿只加临时虚线框',"!!document.querySelector('.reader-text .ask-outline')&&!article.annotations.length&&!sent.length");
  await c.type('根据摘录说明原因');await c.key('keyDown','Enter','Enter');await c.key('keyUp','Enter','Enter');
  check(results,'只发送所选网页文字',await wait("sent.length===1&&sent[0].includes('粘贴的正文')&&!sent[0].includes('另一段不该')&&!!st().blocks.find(b=>b.generation)"));
  await verify('完成时清掉虚线框',"!document.querySelector('.ask-outline')");
  const data=await run(`(async()=>{
    const {archive,unpack}=await import('/src/storage/package.ts');
    const {liveSnapshot}=await import('/src/storage/library.ts');
    const {textDoc}=await import('/src/canvas/duplicate.ts');
    st().addTextBlock({x:20,y:120},textDoc('我写的笔记'));
    for(const content of ['甲','乙'])st().addBookBlock(new Blob([content]),'同名 #1.txt',{x:50,y:100});
    const packed=await archive(liveSnapshot(st().toCanvasFile()));
    const copy=await unpack(packed);
    const base64=await new Promise(res=>{const r=new FileReader();r.onload=()=>res(r.result.split(',')[1]);r.readAsDataURL(packed)});
    const kept=JSON.parse(await copy.assets.get(article.assetRef.path).text());
    return {base64,image:!!Object.values(kept.pictures).flat()[0]?.startsWith('data:image/png;base64,'),assets:copy.assets.size,edges:copy.canvas.edges.length,blocks:copy.canvas.blocks.length};
  })()`);
  check(results,'ZIP 往返保留附件和连线',data.assets===4&&data.edges>0&&data.blocks===6);
  const zip=await JSZip.loadAsync(data.base64,{base64:true,checkCRC32:true});
  const files=Object.keys(zip.files).filter(k=>!zip.files[k].dir);
  const read=path=>zip.file(path).async('string');
  check(results,'独立插图导入后还原',data.image);
  const total=await read('总稿.md');
  const find=dir=>files.find(p=>p.startsWith(dir+'/'));
  const ask=await read(find('提问')),answer=await read(find('AI回答'));
  check(results,'分开保存用户笔记、问题、AI回答',!!find('笔记')&&ask.includes('根据摘录说明原因')&&answer.includes('模型作出的回答')&&!ask.includes('模型作出的回答'));
  check(results,'问题与原件、回答可双向跳转',ask.includes('../文档/')&&ask.includes('../AI回答/')&&answer.includes('../提问/'));
  check(results,'总稿含全文和独立图片',total.includes('粘贴的正文')&&total.includes('我写的笔记')&&total.includes('模型作出的回答')&&!!find('网页图片'));
  const same=await Promise.all(files.filter(p=>p.endsWith('/同名 #1.txt')).map(read));
  check(results,'同名原件不冲突',same.sort().join('')===['甲','乙'].sort().join(''));
  const missing=[];
  for(const path of files.filter(p=>p.endsWith('.md'))){
    for(const [,href] of (await read(path)).matchAll(/\]\(([^)]+)\)/g)){
      if(/^https?:/.test(href))continue;
      const target=decodeURIComponent(new URL(href,'https://example.org/'+path).pathname.slice(1));
      if(!files.includes(target))missing.push(target);
    }
  }
  check(results,'所有本地相对链接都能解析',!missing.length,JSON.stringify(missing));
  await run(`(()=>{
    const before=window.fetch;
    window.fetch=async(url,opts)=>{
      if(url!=='/__canvas/read-web')return before(url,opts);
      if(JSON.parse(opts.body).image)return new Promise(resolve=>window.finishPictures=()=>resolve(Response.json({error:'图片不可用'},{status:404})));
      return Response.json({url:'https://example.org/wait',html:'<article><p>图片还在读取时这段文字应该已经可以打开。</p><img src="/delayed.png"></article>'});
    };
    paste('https://example.org/wait');
  })()`);
  check(results,'图片未完成时已有正文',await wait("!!window.finishPictures"));
  await run("(async()=>{window.slow=st().blocks.at(-1);(await import('/src/reader/readerStore.ts')).useReaderStore.getState().openBook(slow.id)})()");
  check(results,'图片下载期间可以阅读',await wait("document.querySelector('.reader-text')?.innerText.includes('图片还在读取')&&st().getBlock(slow.id).web.linkOnly"));
  await run('finishPictures()');
  check(results,'单张图片失败时保留正文和角标',await wait("st().getBlock(slow.id).web.missed===1&&document.querySelector('.reader-text')?.innerText.includes('图片还在读取')"));
  check(results,'无运行异常',!errors.length,JSON.stringify(errors));
}finally{chrome.kill();if(!summarize(results))process.exitCode=1}

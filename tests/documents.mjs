import JSZip from 'jszip';
import {launchChrome,connect,freshNavigate,sleep,check,summarize} from './cdp.mjs';
function pdf(){
  const pages=[1,2].map(n=>'BT /F1 23 Tf 45 610 Td (Document page '+n+') Tj ET');
  const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    ...[5,6].map(k=>'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 500 700] /Resources << /Font << /F1 7 0 R >> >> /Contents '+k+' 0 R >>'),
    ...pages.map(s=>'<< /Length '+s.length+' >>\nstream\n'+s+'\nendstream'),'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let raw='%PDF-1.4\n',xref='xref\n0 8\n0000000000 65535 f \n';
  objects.forEach((obj,i)=>{xref+=String(raw.length).padStart(10,'0')+' 00000 n \n';raw+=(i+1)+' 0 obj\n'+obj+'\nendobj\n'});
  return btoa(raw+xref+'trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n'+raw.length+'\n%%EOF');
}
const zip=new JSZip();
zip.file('mimetype','application/epub+zip');
zip.file('META-INF/container.xml','<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
zip.file('book.opf',`<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>跨章阅读</dc:title><dc:language>zh</dc:language><dc:identifier id="id">navtest</dc:identifier></metadata>
<manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/><item id="b" href="b.xhtml" media-type="application/xhtml+xml"/><item id="img" href="figure.svg" media-type="image/svg+xml"/></manifest>
<spine><itemref idref="a"/><itemref idref="b"/></spine></package>`);
zip.file('figure.svg','<svg xmlns="http://www.w3.org/2000/svg" width="260" height="110"><rect width="260" height="110" rx="9" fill="#8caeb2"/></svg>');
for(const id of ['a','b'])zip.file(id+'.xhtml','<html xmlns="http://www.w3.org/1999/xhtml"><head><title>测试</title></head><body><p>章节'+id+'的示例正文</p><img src="figure.svg"/></body></html>');
const epub=await zip.generateAsync({type:'base64'});
zip.file('a.xhtml','<html xmlns="http://www.w3.org/1999/xhtml"><head><title>长章节</title></head><body>'+('<p>阅读第一章，跨过多屏之后应该仍能顺畅进入下一章。</p>').repeat(55)+'</body></html>');
const longEpub=await zip.generateAsync({type:'base64',compression:'DEFLATE'});
const word=new JSZip();
const relNS='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rel=(type,target)=>'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="'+relNS+'/'+type+'" Target="'+target+'"/></Relationships>';
word.file('_rels/.rels',rel('officeDocument','word/document.xml'));
word.file('word/_rels/document.xml.rels',rel('image','media/image.png'));
word.file('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="png" ContentType="image/png"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
word.file('word/media/image.png','iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aG3sAAAAASUVORK5CYII=',{base64:true});
word.file('word/document.xml',`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${relNS}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
<w:body><w:p><w:r><w:t>插图示例</w:t></w:r></w:p><w:p><w:r><w:drawing><wp:inline><wp:docPr id="1" name="image" descr="icon"/><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="rId1"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p></w:body></w:document>`);
const docx=await word.generateAsync({type:'base64'});
const results=[],chrome=await launchChrome();
const timeout=setTimeout(()=>{console.error('文档测试超时');chrome.kill();process.exit(1)},42000);
try{
 const c=await connect(),err=[];
 c.on('Page.javascriptDialogOpening',()=>c.send('Page.handleJavaScriptDialog',{accept:true}));
 c.on('Inspector.targetCrashed',()=>{console.error('测试页异常退出');chrome.kill();process.exit(1)});
 c.on('Runtime.exceptionThrown',e=>err.push(e.exceptionDetails.exception?.description||e.exceptionDetails.text));
 const run=x=>c.evaluate(x);
 const wait=async (x,count=32)=>{while(count-->0){if(await run(x))return true;await sleep(150)}return false};
 const click=async sel=>{await run('document.querySelector('+JSON.stringify(sel)+').click()');await sleep(240)};
 const key=async k=>{await c.key('keyDown',k,'Key'+k.toUpperCase());await c.key('keyUp',k,'Key'+k.toUpperCase());await sleep(120)};
 await freshNavigate(c,'http://localhost:5173/');
 await run("localStorage.removeItem('text-canvas.reader.settings')");
 await freshNavigate(c,'http://localhost:5173/');
 await key('h');await c.drag(160,180,210,210);await key('v');
 check(results,'H 抓手与 V 选择',await run('window.__canvasStore.getState().viewport.x===50'));
 await run('window.__canvasStore.getState().setViewport({x:0,y:0,zoom:1})');
 await key('l');check(results,'L 快捷连线',await run("window.__connectStore.getState().mode==='free-ready'"));await key('v');
 await run('window.__books=[]');
 for (const file of [{name:'阅读与记忆.pdf',data:pdf()},{name:'理解知识之间的关联.epub',data:epub}]) {
  await run('window.__books.push({name:'+JSON.stringify(file.name)+',data:""})');
  for(const chunk of file.data.match(/.{1,900}/g))await run("void (window.__books.at(-1).data+='"+chunk+"')");
 }
 await run('window.__dropFiles(window.__books,720,170)');
 await sleep(250);
 const open=async i=>{await run(`document.querySelectorAll('[data-book-block]')[${i}].dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`);await sleep(300)};
 check(results,'两色标识与完整标题',await run("document.querySelectorAll('.doc-sheet').length===2&&window.__canvasStore.getState().blocks[0].accent!==window.__canvasStore.getState().blocks[1].accent"));
 console.log('打开 PDF');
 await open(0);
 await click('[title=阅读排版]');
 const pdfOk=await wait("document.querySelector('.pdf-text')?.textContent?.includes('Document')");
 check(results,'PDF 文字层渲染',pdfOk,await run("document.querySelector('.reader-body')?.innerText.slice(0,180)"));
 if(pdfOk){
  await run(`(() => {
    const el=document.querySelector('.pdf-text span');const r=new Range();r.selectNodeContents(el);
    getSelection().removeAllRanges();getSelection().addRange(r);
    el.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));
  })()`);
  if(await wait("!!document.querySelector('.page-highlight')"))await click('.page-highlight');
  check(results,'高亮生成摘录与同色自动线',await run("document.querySelector('.layer-sources stop')?.getAttribute('stop-color')===window.__canvasStore.getState().blocks[0].accent&&document.querySelector('[data-source-link]')?.getAttribute('stroke').startsWith('url(#source-')&&getComputedStyle(document.querySelector('.quote-card')).backdropFilter.includes('blur')"));
  check(results,'新摘录不遮挡第二本文档',await run("document.querySelector('.asset-quote').getBoundingClientRect().top > document.querySelectorAll('.asset-book')[1].getBoundingClientRect().bottom"));
  await c.screenshot('tests/shots/document-reader.png');
  await click('.reader-mode button:nth-child(2)');await click('[title=下一页]');
  check(results,'PDF 翻页',await wait("document.querySelector('.pdf-text')?.textContent?.includes('page 2')"));
  const w=await run("document.querySelector('.pdf-page').offsetWidth");await click('[title=放大页面]');
  check(results,'PDF 放大',await run("document.querySelector('.pdf-page').offsetWidth")>w);
  await click('.quote-jump');
  check(results,'PDF 摘录跳回源页并恢复高亮',await wait("document.querySelector('.pdf-text')?.textContent?.includes('page 1')&&CSS.highlights.size>0"));
  check(results,'PDF 显示引用页进度并保留第 2 页',await wait("document.querySelector('.reader-return')?.textContent.includes('第 2 页')&&document.querySelector('.reader-progress-label')?.textContent==='50%'"));
  await click('.reader-shortcut');
  check(results,'PDF 返回最新页',await wait("document.querySelector('.pdf-text')?.textContent?.includes('page 2')&&!document.querySelector('.reader-return')"));
  await click('.reader-mode button:first-child');
 }
 console.log('打开 EPUB');
 await click('[title=关闭阅读]');await open(1);
 const first="document.querySelector('.epub-view iframe')?.contentDocument";
 check(results,'EPUB 首章',await wait(first+"?.body?.textContent.includes('章节a')"));
 if(await run(first+"?.querySelector('img')!=null")){
  await run(first+".querySelector('img').click()");await sleep(200);
  check(results,'EPUB 图片放大',await run("document.querySelector('.reader-zoom img')?.naturalWidth>0"));
  if(await run("!!document.querySelector('.reader-zoom')"))await click('[title=关闭大图]');
 }
 const second="Array.from(document.querySelectorAll('.epub-view iframe')).some(f=>f.contentDocument?.body?.textContent.includes('章节b'))";
 check(results,'滚动连续加载下一章',await wait(second));
 await click('[title=阅读排版]');
 await click('.reader-mode button:nth-child(2)');await sleep(1100);await click('.epub-nav-bar [title=下一页]');
 check(results,'EPUB 翻过章节边界',await wait(second));
 await run(`(() => {
   const doc=${first},el=doc.querySelector('p'),r=doc.createRange();r.selectNodeContents(el);
   doc.getSelection().removeAllRanges();doc.getSelection().addRange(r);
   el.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));
 })()`);
 if(await wait("!!document.querySelector('.page-highlight')"))await click('.page-highlight');
 check(results,'EPUB 选字创建摘录',await run("document.querySelectorAll('.asset-quote').length===2&&"+first+".defaultView.CSS.highlights.size>0"));
 await click('.epub-nav-bar [title=上一页]');
 await wait(first+"?.body?.textContent.includes('章节a')");
 await sleep(450);
 check(results,'EPUB 手动回翻时角落图标可用',await wait("document.querySelector('.reader-shortcut')?.ariaDisabled==='false'"));
 await click('.reader-shortcut');
 check(results,'EPUB 从角落回到刚才的章节',await wait(second));
 await click('.epub-nav-bar [title=上一页]');
 await wait(first+"?.body?.textContent.includes('章节a')");
 await sleep(450);
 await click('[title=关闭阅读]');
 await run("document.querySelectorAll('.quote-jump')[1].click()");
 check(results,'重开 EPUB 跳到第二章并恢复高亮',await wait(second+"&&"+first+".defaultView.CSS.highlights.size>0"));
 await click('.reader-shortcut');
 check(results,'EPUB 从引文返回关书前的章节',await wait(first+"?.body?.textContent.includes('章节a')&&!document.querySelector('.reader-return')"));
 await click('[title=阅读排版]');
 await click('.reader-mode button:first-child');
 await sleep(750);
 await click('[title=关闭阅读]');
 await run('window.__word=""');
 for(const chunk of docx.match(/.{1,900}/g))await run("void (window.__word+='"+chunk+"')");
 await run("window.__dropFiles([{name:'图文.docx',data:window.__word}],720,520)");
 await sleep(200);
 await open(2);
 const picture=await wait("document.querySelector('.reader-picture')?.naturalWidth>0");
 check(results,'DOCX 内嵌图片与正文',picture&&await run("document.querySelector('.reader-text').textContent.includes('插图示例')"));
 if(picture){
   await click('.reader-picture');
   check(results,'DOCX 点击放大',await run("document.querySelector('.reader-zoom img')?.naturalWidth>0"));
   await c.key('keyDown','Escape','Escape');await c.key('keyUp','Escape','Escape');await sleep(180);
   check(results,'Esc 仅退出大图',await run("!!document.querySelector('.reader-panel')&&!document.querySelector('.reader-zoom')"));
 }
 await click('[title=关闭阅读]');
 await run('window.__longBook=""');
 for(const chunk of longEpub.match(/.{1,900}/g))await run("void (window.__longBook+='"+chunk+"')");
 await run("window.__dropFiles([{name:'长章节.epub',data:window.__longBook}],780,640)");
 await sleep(200);
 await open(3);
 const scroll="document.querySelector('.epub-view .epub-container')";
 check(results,'多屏 EPUB 可以滚动',await wait(scroll+'?.scrollHeight>1250'));
 for(let i=0;i<10;i++){
   await c.wheel(320,435,0,550);await sleep(210);
   if(await run(second+"&&"+scroll+".scrollTop+"+scroll+".clientHeight>="+scroll+".scrollHeight-4"))break;
 }
 check(results,'滚轮直接进入下一章节',await wait(second+"&&"+scroll+".scrollTop>500&&"+scroll+".scrollTop+"+scroll+".clientHeight>="+scroll+".scrollHeight-4",8));
 await sleep(450);
 const latest=await run(scroll+'.scrollTop');
 await c.wheel(320,435,0,-1050);
 await sleep(550);
 await c.screenshot('tests/shots/epub-corner.png');
 check(results,'EPUB 滚动回看后可返回',await wait("document.querySelector('.reader-shortcut').ariaDisabled==='false'"));
 await click('.reader-shortcut');
 check(results,'EPUB 滚动返回原屏',await wait(scroll+'.scrollTop>='+ (latest-85)),String(await run(scroll+'.scrollTop'))+'/'+latest);
 await click('[title=关闭阅读]');
 const matches=await run(`(async()=>{
   const {documentIndex}=await import('/src/reader/libraryIndex.ts');
   const docs=window.__canvasStore.getState().blocks.filter(b=>b.kind==='book');
   return Promise.all(['Document page 2','章节b','插图示例'].map(async(query,i)=>{
     const hits=await documentIndex(docs[i]).search({query,exact:true});
     return hits[0]?.section;
   }));
 })()`);
 check(results,'全文检索定位 PDF 页、EPUB 节、Word 原文',matches.join(',')==='2,1,0',JSON.stringify(matches));
 check(results,'页面无异常',err.length===0,JSON.stringify(err).slice(0,600));
 await freshNavigate(c,'http://localhost:5173/tests/highlight-materials.html',600);
 await c.screenshot('tests/shots/highlight-materials.png');
}finally{clearTimeout(timeout);chrome.kill();if(!summarize(results))process.exitCode=1}

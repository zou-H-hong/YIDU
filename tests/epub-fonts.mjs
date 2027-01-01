import JSZip from 'jszip';
import {launchChrome,connect,freshNavigate,sleep,check,summarize} from './cdp.mjs';
const zip=new JSZip();
zip.file('mimetype','application/epub+zip');
zip.file('META-INF/container.xml','<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
zip.file('book.opf',`<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>排版测试</dc:title><dc:language>zh</dc:language><dc:identifier id="id">font-test</dc:identifier></metadata>
<manifest><item id="page" href="page.xhtml" media-type="application/xhtml+xml"/></manifest>
<spine><itemref idref="page"/></spine></package>`);
zip.file('page.xhtml','<html xmlns="http://www.w3.org/1999/xhtml"><head><title>排版测试</title></head><body><p style="font-family:serif;font-size:12px!important;line-height:13px!important;font-weight:normal">书中的一段话，中文正文。</p></body></html>');
const data=await zip.generateAsync({type:'base64'});
const results=[],chrome=await launchChrome();
try {
  const c=await connect();
  await freshNavigate(c,'http://localhost:5173/#demo');
  await c.evaluate(`window.__dropFiles([{name:'排版.epub',data:'${data}'}],650,470)`);
  await sleep(200);
  const pt=await c.evaluate(`(() => {
    const r=document.querySelector('[data-book-block]').getBoundingClientRect();
    return [r.x+r.width/2,r.y+r.height/2];
  })()`);
  await c.dblclick(...pt);
  await sleep(1600);
  await c.evaluate("document.querySelector('[title=阅读排版]').click()");
  await sleep(150);
  const font=async id=>{
    await c.evaluate("document.querySelector('[title=阅读字体]').click()");
    await sleep(140);
    await c.evaluate(`document.querySelector('${id==='add'?'.font-local':'[data-font='+id+']'}').click()`);
    await sleep(350);
    return c.evaluate(`(async () => {
      const doc=document.querySelector('.epub-view iframe')?.contentDocument;
      const p=doc?.querySelector('p');
      if (!p) return {};
      const font=doc.defaultView.getComputedStyle(p).fontFamily;
      const glyphs=await doc.fonts.load('18px '+font, p.textContent).catch(e=>[{family:String(e)}]);
      await doc.fonts.ready;
      return {font,faces:Array.from(doc.fonts).map(f=>[f.family,f.status]),loaded:glyphs.map(f=>f.family)};
    })()`);
  };
  const kai=await font('kai'), hei=await font('hei'), song=await font('song');
  check(results,'EPUB 正文切换楷体',kai.loaded.includes('Reader-kai'),JSON.stringify(kai.loaded));
  check(results,'EPUB 加载开源黑体',hei.loaded.some(f=>f.includes('Reader-hei')),JSON.stringify(hei).slice(0,70));
  check(results,'EPUB 切回开源宋体',song.loaded.some(f=>f.includes('Reader-song')),JSON.stringify(song).slice(0,70));
  const typography=await c.evaluate(`(async()=>{
    const set=(name,value)=>{const el=document.querySelector('[aria-label="'+name+'"]');el.value=value;el.dispatchEvent(new Event('change',{bubbles:true}))};
    document.querySelector('[aria-label=增大字号]').click();set('字重','600');set('行距','2.4');
    await new Promise(r=>setTimeout(r,950));
    const doc=document.querySelector('.epub-view iframe').contentDocument;
    const p=doc.querySelector('p'),css=doc.defaultView.getComputedStyle(p);
    const seen=await doc.fonts.load('600 20px '+css.fontFamily,p.textContent);
    return [css.fontSize,css.lineHeight,css.fontWeight,seen.some(f=>f.family.includes('Reader-song'))];
  })()`);
  check(results,'EPUB 内联排版也可调整字号、行距、可变字重和离线字体',JSON.stringify(typography)==='["20px","48px","600",true]',JSON.stringify(typography));
  check(results,'常规阅读宽度排版工具单行',await c.evaluate("document.querySelector('.reader-settings-bar').offsetHeight<58"));
  await c.screenshot('tests/shots/reader-fonts.png');
  await font('add');
  await c.evaluate(`(async()=>{
    const dt=new DataTransfer();
    dt.items.add(new File([await (await fetch('/fonts/reader/ma.woff2')).blob()],'epub-test.woff2'));
    const input=document.querySelector('.reader-font-dialog input[type=file]');input.files=dt.files;input.dispatchEvent(new Event('change',{bubbles:true}));
  })()`);
  await sleep(1000);
  check(results,'EPUB 子文档应用导入字体',await c.evaluate(`(()=>{
    const doc=document.querySelector('.epub-view iframe').contentDocument;
    const style=doc.defaultView.getComputedStyle(doc.querySelector('p'));
    return [...doc.fonts].some(f=>f.family.startsWith('user-')&&style.fontFamily.includes(f.family)&&f.status==='loaded');
  })()`));
} finally {
  chrome.kill();
  if (!summarize(results)) process.exitCode=1;
}

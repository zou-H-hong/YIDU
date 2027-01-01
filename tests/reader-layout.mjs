import JSZip from 'jszip';
import {launchChrome,connect,freshNavigate,sleep,check,summarize} from './cdp.mjs';

const zip=new JSZip();
zip.file('mimetype','application/epub+zip');
zip.file('META-INF/container.xml','<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
zip.file('book.opf',`<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>图文</dc:title><dc:language>zh</dc:language><dc:identifier id="id">layout</dc:identifier></metadata>
<manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/><item id="img" href="wide.svg" media-type="image/svg+xml"/></manifest>
<spine><itemref idref="a"/></spine></package>`);
zip.file('wide.svg','<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="800"><rect width="1600" height="800" fill="#8caeb2"/></svg>');
zip.file('a.xhtml','<html xmlns="http://www.w3.org/1999/xhtml"><head><title>图文</title></head><body><figure><img style="max-width:1600px!important;height:800px!important" width="1600" height="800" src="wide.svg"/></figure>'+
  '<p>阅读区宽度改变时，每行容纳的文字数量跟着变化。</p>'.repeat(65)+'</body></html>');
const epub=await zip.generateAsync({type:'base64',compression:'DEFLATE'});
const results=[], chrome=await launchChrome();
try{
  const c=await connect(), errors=[];
  c.on('Runtime.exceptionThrown',e=>errors.push(e.exceptionDetails.exception?.description||e.exceptionDetails.text));
  const run=s=>c.evaluate(s);
  const click=async selector=>{await run(`document.querySelector('${selector}').click()`);await sleep(180)};
  const open=async i=>{await run(`document.querySelectorAll('[data-book-block]')[${i}].dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))`)};
  const width=async w=>{
    const from=await run("document.querySelector('.reader-panel').offsetWidth");
    await c.drag(from-2,300,w-2,300);
    await sleep(450);
  };
  const verify=async (name,expr)=>check(results,name,await run(expr));
  await freshNavigate(c,'http://localhost:5173/');
  await run(`(()=>{
    const canvas=document.createElement('canvas');
    canvas.width=1600;canvas.height=800;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#8caeb2';ctx.fillRect(0,0,1600,800);
    const wide=canvas.toDataURL();
    canvas.width=400;canvas.height=2400;
    ctx.fillStyle='#b18b60';ctx.fillRect(0,0,400,2400);
    const article={text:'宽度测试\\n\\n'+('每行字数随宽度变化。把插图放进栏内，检查比例和位置。\\n\\n').repeat(63)+'末段',
      pictures:{1:[wide],4:[canvas.toDataURL()]}};
    const add=window.__canvasStore.getState().addBookBlock;
    add(new Blob([JSON.stringify(article)]),'图文',{x:700,y:200},{url:'https://example.org',savedAt:Date.now(),missed:0});
  })()`);
  await sleep(200);
  await open(0);
  await sleep(450);
  const closed="!document.querySelector('.reader-settings-bar')&&document.querySelector('[title=阅读排版]').ariaExpanded==='false'";
  await verify('首次阅读收起排版',closed);
  const measure=async (name,count,epub=false,paged=false)=>{
    const info=await run(`(()=>{
      const frame=document.querySelector('.epub-view iframe');
      const body=${epub} ? frame?.contentDocument?.body : document.querySelector('.reader-text');
      const sc=document.querySelector('${epub?'.epub-container':'.txt-scroll'}');
      if(!body || !sc || !body.querySelector('img'))return {};
      const img=body.querySelector('img').getBoundingClientRect();
      const cols=[...body.querySelectorAll('p')].flatMap(p=>[...p.getClientRects()]);
      const start=body.getBoundingClientRect().left;
      const first=cols.filter(r=>r.left-start<sc.clientWidth-1);
      const nav=document.querySelector('.reader-nav-bar,.epub-nav-bar');
      return {columns:new Set(first.map(r=>Math.round(r.left))).size, w:sc.clientWidth,total:sc.scrollWidth,
        text:Math.round(first[0]?.width), image:Math.round(img.width), h:Math.round(img.height),
        navFits:nav.scrollWidth<=nav.clientWidth};
    })()`);
    check(results,name,info.columns===count && info.image>0 && info.image<=info.text+1 &&
      Math.abs(info.image-2*info.h)<=1 && info.navFits &&
      (paged ? info.total>info.w && info.total%info.w===0 : info.total<=info.w+1),JSON.stringify(info));
  };
  await width(320);
  await measure('窄面板单栏',1);
  await width(900);
  await measure('普通宽度仍是单栏',1);
  await width(1100);
  await measure('超宽时切为两栏',2);
  await width(720);
  await measure('缩回单栏',1);
  await click('[title=阅读排版]');
  await verify('分栏只提供 1、2、3',"[...document.querySelectorAll('[aria-label=分栏] button')].map(b=>b.textContent).join()==='1,2,3'");
  await click('[title="3 栏"]');
  await measure('网页三栏，宽图等比缩放',3);
  await click('.reader-mode button:last-child');
  await measure('三栏翻页每屏完整',3,false,true);
  await verify('竖图在一栏内完整显示且比例不变',`(()=>{
    const body=document.querySelector('.reader-text').getBoundingClientRect();
    const r=document.querySelectorAll('.reader-picture')[1].getBoundingClientRect();
    return r.height>0 && r.top>=body.top && r.bottom<=body.bottom+1 && Math.abs(r.width*6-r.height)<1;
  })()`);
  await click('.reader-nav-bar .nav-arrow[title^=下一页]');
  await sleep(550);
  await width(845);
  await verify('拖宽后三栏仍对齐整屏',`(()=>{const sc=document.querySelector('.txt-scroll');return sc.scrollLeft>0&&sc.scrollLeft%sc.clientWidth===0})()`);
  await run("document.querySelector('.txt-scroll').scrollLeft=1e7");
  await sleep(150);
  await verify('末页可见最后一段',`(()=>{const r=[...document.querySelectorAll('.reader-para')].at(-1).getBoundingClientRect();return r.left>=0&&r.right<845})()`);
  await click('.reader-mode button:first-child');
  await click('[title=关闭阅读]');
  await open(0);
  await sleep(280);
  await verify('重开后收起排版，保留手动三栏',closed+"&&getComputedStyle(document.querySelector('.reader-text')).columnCount==='3'");
  await run(`window.__dropFiles([{name:'分栏.epub',data:'${epub}'}],850,430)`);
  await sleep(300);
  await open(1);
  await sleep(1200);
  await measure('EPUB 三栏插图',3,true);
  await width(630);
  await measure('EPUB 缩窄后跟随面板重排',3,true);
  await click('[title=阅读排版]');
  await click('[title="2 栏"]');
  await measure('EPUB 改为双栏',2,true);
  await click('.reader-mode button:last-child');
  await sleep(1200);
  await measure('EPUB 双栏翻页',2,true,true);
  await click('[title="3 栏"]');
  await sleep(350);
  await measure('EPUB 三栏翻页',3,true,true);
  await width(1080);
  await measure('超宽时保留手动三栏',3,true,true);
  await click('[title="1 栏"]');
  await measure('超宽时仍可指定单栏',1,true,true);
  check(results,'无运行异常',!errors.length,errors.join(','));
}finally{chrome.kill();if(!summarize(results))process.exitCode=1}

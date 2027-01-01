import {Readability} from '@mozilla/readability';
import {parse,serialize,type DefaultTreeAdapterTypes as Tree} from 'parse5';

export type WebArticle={title:string;url:string;text:string;headings?:{title:string;offset:number;depth:number}[];pictures:Record<number,string[]>;savedAt:number;missed:number};
type Source={url:string;html:string;plain?:boolean};
const raster=/^data:image\/(png|jpe?g|gif|webp|avif);base64,[a-z0-9+/=\s]+$/i;
function absolute(value:string,base:string){
  if(!value)return '';
  try{
    const u=new URL(value,base||undefined);
    return /^https?:$/.test(u.protocol)&&!u.username&&!u.password?u.href:'';
  }catch{return ''}
}
async function request(url:string,image:boolean,signal:AbortSignal){
  const response=await fetch('/__canvas/read-web',{method:'POST',signal,
    headers:{'Content-Type':'application/json','X-Canvas-Reader':'1'},body:JSON.stringify({url,image})});
  const data=await response.json().catch(()=>null);
  if(!response.ok||!data)throw Error(data?.error||'当前版本无法下载此网页');
  return data;
}

// 先解析为普通数据，移除主动内容与资源地址，再交给正文提取器。画布只渲染纯文本和本地位图。
function extract(source:Source){
  const tree=parse(source.html);
  const skip=new Set(['script','style','svg','math','iframe','object','embed','form','template','link','base','audio','video','canvas','noscript']);
  const sources:string[]=[];
  let base=source.url;
  function clean(node:Tree.ParentNode,depth=0){
    if(depth>150){node.childNodes=[];return}
    node.childNodes=node.childNodes.filter(child=>{
      if(!('tagName' in child))return child.nodeName==='#text';
      const attr=(name:string)=>child.attrs.find(a=>a.name===name)?.value??'';
      if(child.tagName==='base')base=absolute(attr('href'),base)||base;
      if(skip.has(child.tagName)||attr('aria-hidden')==='true'||child.attrs.some(a=>a.name==='hidden'))return false;
      const src=attr('data-src')||attr('data-original')||attr('data-lazy-src')||attr('src')||attr('srcset').split(/[ ,]/)[0];
      const href=attr('href');
      child.attrs=child.attrs.filter(a=>['alt','class','id','title','lang','name','content','property','itemprop','role'].includes(a.name));
      if(child.tagName==='img'&&src)child.attrs.push({name:'data-picture',value:String(sources.push(src)-1)});
      if(child.tagName==='a'&&href)child.attrs.push({name:'data-link',value:href});
      clean(child,depth+1);
      return true;
    });
  }
  clean(tree);
  const doc=document.implementation.createHTMLDocument('');
  doc.documentElement.innerHTML=serialize(tree);
  const articles=doc.querySelectorAll('article');
  const fallback=articles.length===1?articles[0]:doc.querySelector('main,[role=main]')??doc.body;
  fallback.querySelectorAll('nav,aside,footer,[role=navigation]').forEach(el=>el.remove());
  let article=null;
  try{
    article=new Readability(doc.cloneNode(true) as Document,{charThreshold:100,maxElemsToParse:70000,serializer:el=>el}).parse();
  }catch{/* 正文识别失败仍可保留静态页面 */}
  const candidate=article?.content as HTMLElement|undefined;
  // 正文识别有时丢掉文末插图、短段或链接。对结构明确的文章和短网页保留原有结构。
  const length=fallback.textContent.trim().length;
  const structured=articles.length===1||length<600;
  const root=!structured&&candidate&&candidate.textContent.trim().length>=Math.min(100,length*.65)?candidate:fallback;
  const title=(article?.title||doc.querySelector('h1')?.textContent||doc.title||'网页摘录').trim().slice(0,180);
  const parts:string[]=[title];
  if(root===candidate&&article?.byline)parts.push(article.byline.trim().replace(/\s+/g,' '));
  const images:{index:number;url:string}[]=[];
  const links=new Map<string,string>();
  let line='';
  const end=()=>{
    const value=line.replace(/\s+/g,' ').trim();
    if(value&&value!==title)parts.push(value);
    line='';
  };
  function visit(node:Node){
    if(node.nodeType===3){line+=node.textContent;return}
    if(!(node instanceof Element))return;
    const name=node.tagName;
    const block=/^(P|H[1-6]|DIV|SECTION|UL|OL|BR|TR|LI|BLOCKQUOTE|FIGURE|FIGCAPTION|PRE|HR)$/.test(name);
    if(block)end();
    if(/^H[1-6]$/.test(name)&&node.textContent.trim()!==title)line='#'.repeat(Math.min(3,Number(name[1])))+' ';
    if(name==='LI')line+='• ';
    if(name==='TD'||name==='TH')line+='　';
    if(name==='IMG'){
      end();
      const src=sources[Number(node.getAttribute('data-picture')??-1)]??'';
      const url=raster.test(src)?src:absolute(src,base);
      const alt=node.getAttribute('alt')?.trim();
      if(url)images.push({index:parts.length-1,url});
      if(alt)parts.push(alt.replace(/\s+/g,' '));
    }
    if(name==='A'&&links.size<100){
      const href=absolute(node.getAttribute('data-link')??'',base);
      const label=node.textContent.trim().replace(/\s+/g,' ').slice(0,100);
      if(href&&label)links.set(href,label);
    }
    node.childNodes.forEach(visit);
    if(block)end();
  }
  visit(root);end();
  if(!images.length&&(parts.length<2||parts.slice(1).join('').length<12))throw Error('未提取到足够的正文');
  if(links.size)parts.push('## 文中链接',...[...links].map(([url,label])=>label+'　'+url));
  const headings=[];
  let offset=0;
  for(let i=0;i<parts.length;i++){
    const match=/^(#{1,3}) (.*)$/.exec(parts[i]);
    if(match){
      parts[i]=match[2];
      headings.push({title:parts[i],offset,depth:match[1].length-1});
    }
    offset+=parts[i].length+2;
  }
  return {title,text:parts.join('\n\n'),images,headings};
}

export async function prepareWeb(url:string,file:File|null,manual:string,signal:AbortSignal,progress:(s:string)=>void){
  if(url&&!absolute(url,''))throw Error('请输入有效的 HTTP 或 HTTPS 网址');
  if(file&&file.size>32*1024*1024)throw Error('HTML 文件过大，请粘贴正文');
  progress('正在读取网页…');
  const source:Source=manual?{url,html:manual,plain:true}:file?{url,html:await file.text()}:await request(url,false,signal);
  signal.throwIfAborted();
  const {title,text,images,headings}=source.plain?
    {title:source.html.trim().split('\n')[0].slice(0,60),text:source.html.trim(),images:[],headings:[]}:extract(source);
  const saved:WebArticle={title:title||file?.name||'网页摘录',url:source.url,text,headings,pictures:{},savedAt:Date.now(),missed:images.length};
  return {article:saved,images,local:!!file};
}

export async function fromClipboard(url:string,clip:import('./webPreview').Clip,signal:AbortSignal){
  let result:Prepared|undefined;
  if(clip.html&&clip.html.length<32*1024*1024&&(!/<a\b/i.test(clip.html)||/<(article|p|img|br|div|section|h[1-6])\b/i.test(clip.html))){
    try{
      const copy=await prepareWeb(url,new File([clip.html],'网页.html'),'',signal,()=>{});
      const body=copy.article.text.split('\n\n## 文中链接')[0].split('\n\n').slice(1).join('').trim();
      if(copy.images.length||(body&&absolute(body,'')!==url)){
        result={...copy,local:false};
      }
    }catch{signal.throwIfAborted()}
  }
  const text=clip.text?.trim();
  if(!result&&text)result=await prepareWeb(url,null,text,signal,()=>{});
  if(clip.images?.length&&!result?.images.length){
    result??=await prepareWeb(url,null,new URL(url).hostname,signal,()=>{});
    let encoded=0;
    for(const file of clip.images.slice(0,12)){
      signal.throwIfAborted();
      if(file.size>8*1024*1024||!/^image\/(png|jpeg|gif|webp|avif)$/i.test(file.type))continue;
      const data=await new Promise<string>(resolve=>{
        const r=new FileReader();r.onloadend=()=>resolve(String(r.result??''));r.readAsDataURL(file);
      });
      if((encoded+=data.length)>28*1024*1024)break;
      if(raster.test(data))result.images.push({index:0,url:data});
    }
    result.article.missed=result.images.length;
    if(!text&&!result.images.length)throw Error('无图片');
  }
  if(!result)throw Error('仅保存网址');
  return result;
}

export type Prepared=Awaited<ReturnType<typeof prepareWeb>>;
export async function savePictures({article,images,local}:Prepared,signal:AbortSignal,progress:(s:string)=>void){
  const saved={...article,savedAt:Date.now(),pictures:{} as WebArticle['pictures']};
  let bytes=0,index=0;
  const limit=Math.min(images.length,48);
  const results:string[]=[];
  async function worker(){
    while(index<limit&&bytes<28*1024*1024){
      const i=index++,image=images[i];
      signal.throwIfAborted();
      progress('保存插图 '+(i+1)+' / '+limit);
      try{
        const data:string=raster.test(image.url)?image.url:local?'':(await request(image.url,true,signal)).data;
        if(!raster.test(data)||bytes+data.length>28*1024*1024)continue;
        bytes+=data.length;results[i]=data;
      }catch{signal.throwIfAborted()}
    }
  }
  await Promise.all(Array.from({length:4},worker));
  results.forEach((data,i)=>{
    (saved.pictures[images[i].index]??=[]).push(data);
    saved.missed--;
  });
  return saved;
}

export async function captureWeb(...args:Parameters<typeof prepareWeb>){
  return savePictures(await prepareWeb(...args),args[3],args[4]);
}

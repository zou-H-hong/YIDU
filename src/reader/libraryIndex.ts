import type {BookBlockData} from '../store/types';
import {readingBlob} from './webPreview';
import epub from 'epubjs';
import type {Chapter} from './nav';

export type Part={text:string;title:string;section:number;headings?:Chapter[]};
export type Heading=Chapter & {section:number;chapter:number};
export type Passage=Heading & {body:string;excerpt:string;needle:string;score:number};
export type Citation=Pick<Passage,'section'|'offset'|'title'|'needle'|'excerpt'> & {bookId:string};
export type Search={query:string;terms?:string[];chapters?:number[];exact?:boolean;limit?:number};

async function partsFor(book:BookBlockData,blob:Blob):Promise<Part[]>{
  if(book.format==='web'){
    const {readWeb}=await import('./webSnapshot');
    const {text,headings}=await readWeb(blob);
    return [{text,headings:headings.length?headings:undefined,title:book.fileName,section:0}];
  }
  if(book.format==='docx'){
    const {readDocx}=await import('./docx');
    const {text,headings}=await readDocx(blob);
    return [{text,headings:headings.length?headings:undefined,title:'正文',section:0}];
  }
  const parts:Part[]=[];
  if(book.format==='pdf'){
    const {openPdf}=await import('./pdfSource');
    const job=openPdf(blob);
    try{
      const pdf=await job.task.promise;
      const titles=new Map<number,{title:string;depth:number}>();
      async function walk(items:Awaited<ReturnType<typeof pdf.getOutline>>,depth=0){
        for(const item of items??[]){
          try{
            const dest=typeof item.dest==='string'?await pdf.getDestination(item.dest):item.dest;
            if(dest?.length){
              const n=typeof dest[0]==='number'?dest[0]:await pdf.getPageIndex(dest[0]);
              titles.set(n+1,{title:item.title,depth});
            }
          }catch{ /* 无效书签不阻断正文提取。 */ }
          if(item.items?.length)await walk(item.items,depth+1);
        }
      }
      await walk(await pdf.getOutline().catch(()=>[]));
      let title='';
      for(let section=1;section<=pdf.numPages;section++){
        const page=await pdf.getPage(section);
        const content=await page.getTextContent();
        const heading=titles.get(section);
        if(heading)title=heading.title;
        const label=(title?title+' · ':'')+'第 '+section+' 页';
        parts.push({section,title:label,headings:[{title:label,offset:0,depth:heading?.depth??(title?1:0)}],
          text:content.items.map(item=>'str' in item?item.str+(item.hasEOL?'\n':''):'').join('')});
        page.cleanup();
      }
    }finally{job.close()}
  }else{
    const bk=epub();
    try{
      await bk.open(await blob.arrayBuffer(),'binary');
      const nav=await bk.loaded.navigation;
      const labels=new Map<string,{title:string;depth:number}>();
      function walk(items:typeof nav.toc,depth=0){
        for(const item of items??[]){
          labels.set(item.href.split('#')[0],{title:item.label.trim(),depth});
          if(item.subitems?.length)walk(item.subitems,depth+1);
        }
      }
      walk(nav.toc);
      for(let section=0;section<=bk.spine.last().index;section++){
        const page=bk.spine.get(section);
        if(!page)continue;
        await page.load(bk.load.bind(bk));
        const doc=page.document,meta=labels.get(page.href);
        const title=meta?.title||doc.querySelector('h1,h2,title')?.textContent?.trim()||'第 '+(section+1)+' 节';
        const body=doc.querySelector('body');
        const text=body?.textContent??'';
        parts.push({text,section,title,headings:[{title,depth:meta?.depth??0,offset:0}]});
        page.unload();
      }
    }finally{bk.destroy()}
  }
  return parts;
}

// 每本书一个后台索引。只保留近期访问的三份，按 Blob 身份隔离不同画布。
class LocalIndex{
  worker=new Worker(new URL('./libraryIndex.worker.ts',import.meta.url),{type:'module'});
  pending=new Map<number,{resolve:(value:unknown)=>void;reject:(e:Error)=>void}>();
  built=false;
  closed=false;
  sequence=0;
  ready:Promise<Heading[]>;
  constructor(blob:Blob,book?:BookBlockData){
    this.worker.onmessage=({data})=>{
      const req=this.pending.get(data.id);
      this.pending.delete(data.id);
      if(data.error)req?.reject(new Error(data.error));else req?.resolve(data.value);
    };
    this.worker.onerror=()=>this.close();
    this.ready=this.build(blob,book).then(outline=>{this.built=true;return outline});
  }
  async build(blob:Blob,book?:BookBlockData){
    if(!book||book.format==='txt'||book.format==='md')return this.call<Heading[]>({blob});
    const parts=await partsFor(book,blob);
    if(!parts.some(p=>p.text.trim()))throw new Error('未找到可检索的文字，扫描件需先做文字识别。');
    return this.call<Heading[]>({parts});
  }
  call<T>(msg:object){
    return new Promise<T>((resolve,reject)=>{
      const id=++this.sequence;
      if(this.closed)throw new Error('本地索引已释放，请重新查询。');
      this.pending.set(id,{resolve:value=>resolve(value as T),reject});
      this.worker.postMessage({...msg,id});
    });
  }
  async search(request:Search){
    await this.ready;
    return this.call<Passage[]>({request});
  }
  close(){
    this.closed=true;
    this.worker.terminate();
    this.pending.forEach(p=>p.reject(new Error('本地检索已停止。')));
    this.pending.clear();
  }
}
const cache=new Map<Blob,LocalIndex>();
export function documentIndex(book:BookBlockData){
  const blob=readingBlob(book);
  if(!blob&&book.web?.linkOnly)throw Error('网页正文还未保存。请稍候，或点击卡片角标重试。');
  if(!blob)throw new Error('找不到原始文档，请重新导入。');
  const cached=cache.get(blob);
  const index=cached&&!cached.closed?cached:new LocalIndex(blob,book);
  cache.delete(blob);
  cache.set(blob,index);
  const trim=()=>{
    for(const [key,value] of cache){
      if(cache.size<=3)break;
      if(value.built&&!value.pending.size&&value!==index){cache.delete(key);value.close()}
    }
  };
  void index.ready.then(trim,()=>{cache.delete(blob);index.close()});
  return index;
}
export async function searchLongText(text:string,request:Search){
  const index=new LocalIndex(new Blob([text]));
  try{return await index.search(request)}finally{index.close()}
}

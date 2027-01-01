import {create} from 'zustand';
import {useCanvasStore} from '../store/canvasStore';
import type {Block,CanvasFile,KnowledgeKind as Kind,KnowledgeSource as Source,TextBlockData,Bounds} from '../store/types';
import {editOtherCanvas,ensureSaved,openCanvas,saveNow,useLibrary} from '../storage/useAutosave';
import {idbGet,idbSet} from '../storage/idb';
import {emptyCanvasFile} from '../storage/schema';
import {listEntries} from '../storage/library';
import {newId} from '../utils/id';
import {fitAll} from '../canvas/CanvasNavigation';
import {collect,docText,shifted,textDoc} from '../canvas/duplicate';
import {encompass} from '../store/groups';
import {fromBlock} from '../ai/branch';
import type {Picked} from '../ai/holding';

export const HOME='knowledge-home';
export const names={people:'人物',concept:'关键概念',insight:'我的认知'};
export const kinds=Object.keys(names) as Kind[];
export type Card=TextBlockData & {knowledge:NonNullable<TextBlockData['knowledge']>};
export function isCard(b:Block):b is Card{
  return b.kind==='text'&&!!b.knowledge&&kinds.includes(b.knowledge.kind)&&Array.isArray(b.knowledge.sources);
}
export type Item={text:string; sources:Source[]; ai?:boolean};
export type Row={canvas:string; block:string; title:string; text:string; kind?:Kind; sources:Source[]; date:number; moved?:boolean; ai?:boolean};
type Auto=Item & {kind:Kind; key:string};
type Index={revision:string; rows:Row[]; auto:Auto[]};
const defaults={people:true,concept:true,link:true,group:true,scope:'all',included:[] as string[],excluded:[] as string[],lines:'selected'};
const configKey='text-canvas.knowledge.v1';
function loadSettings():typeof defaults{
  try{return {...defaults,...JSON.parse(localStorage.getItem(configKey)||'{}')}}catch{return defaults}
}
type Panel='browse'|'organize'|'settings'|'collect'|'move';
export const useKB=create<{
  config:typeof defaults; rows:Row[]; count:number; time:number; scanning:boolean;
  panel?:Panel; similar?:string; destination?:string; items:Item[]; kind:Kind; query:string; notice:string; back?:string;
}>(()=>({config:loadSettings(),rows:[],count:0,time:0,scanning:false,items:[],kind:'concept',query:'',notice:''}));
const state=useKB.getState,patch=useKB.setState,library=useLibrary.getState,store=useCanvasStore.getState;
let noticeTimer:number;
export function notify(notice:string){
  window.clearTimeout(noticeTimer);
  patch({notice});
  noticeTimer=window.setTimeout(()=>patch({notice:''}),4200);
}
export function fail(e:unknown){notify(e instanceof Error?e.message:'知识库操作失败，请重试')}
export function panel(panel?:Panel,query=''){patch({panel,query,notice:'',items:[],similar:undefined})}
export function configure(change:Partial<typeof defaults>){
  const config={...state().config,...change};
  localStorage.setItem(configKey,JSON.stringify(config));
  patch({config});
  schedule();
}
export function inScope(id:string){
  const c=state().config;
  return id===HOME||(!c.excluded.includes(id)&&(c.scope==='all'||c.included.includes(id)));
}
export function titleOf(text:string){return text.trim().split('\n')[0].replace(/^[#* ]+|[* ]+$/g,'').slice(0,96)}
export function normalized(text:string){return titleOf(text).normalize('NFKC').toLowerCase().replace(/\s+/g,'')}
export function unpackReference(id:string){
  if(!id.startsWith('kb:'))return;
  try{
    const pair=JSON.parse(id.slice(3));
    if(Array.isArray(pair)&&pair.length===2&&pair.every(s=>typeof s==='string'))return {canvas:pair[0] as string,block:pair[1] as string};
  }catch{/* 老版本或无效引用不跳转 */}
}
export function resolveRef(canvas:string,block:string){
  const matches=state().rows.filter(r=>r.block===block);
  return matches.find(r=>r.canvas===canvas)??(matches.length===1&&matches[0].moved?matches[0]:undefined);
}
function keyOf(s:Source){return JSON.stringify([s.canvas,s.block,s.excerpt?.section,s.excerpt?.from,s.excerpt?.to])}
function unique(sources:Source[]){return [...new Map(sources.map(s=>[keyOf(s),s])).values()]}
function material(b:Block,id:string,title:string,excerpt?:Picked['excerpt']):Item{
  const m=fromBlock(b);
  const text=excerpt?.text??(b.kind==='text'?docText(b.doc):b.kind==='quote'?[b.quote,b.note].filter(Boolean).join('\n'):m.body);
  const g=b.kind==='text'?b.generation:undefined;
  const sources:Source[]=[{canvas:id,block:b.id,title,label:g?'AI 回答 · '+g.prompt.slice(0,60):m.label,excerpt}];
  for(const s of g?.sources??[]){
    const ext=unpackReference(s.id);
    sources.push({canvas:ext?.canvas??id,block:ext?.block??s.id,title:ext?library().entries.find(e=>e.id===ext.canvas)?.title??'知识库':title,label:s.label,excerpt:s.excerpt});
  }
  if(b.kind==='quote')sources.push({canvas:id,block:b.bookBlockId,title,label:b.source.bookName});
  if(isCard(b))sources.push(...b.knowledge.sources);
  return {text:text.trim(),sources:unique(sources),ai:!!g||isCard(b)&&b.knowledge.ai};
}
export function capture(picks:Picked[],kind:Kind='concept',destination=HOME){
  const st=store();
  const items=picks.flatMap(p=>{
    const b=st.getBlock(p.id)??st.sidebarAnswers.find(a=>a.id===p.id);
    if(!b){
      const ref=unpackReference(p.id);
      const row=ref&&resolveRef(ref.canvas,ref.block);
      return row?[{text:row.text,ai:row.ai,sources:unique([{canvas:row.canvas,block:row.block,title:row.title,label:titleOf(row.text)},...row.sources])}]:[];
    }
    if(b.kind==='image'||b.kind==='file'||b.kind==='video')return [];
    const item=material(b,library().active,st.title,p.excerpt);
    return item.text?[item]:[];
  });
  if(!items.length){notify('请选中文字、笔记、引文或共读回答');return}
  patch({items,kind,destination,panel:'collect',notice:''});
}

function indexFile(file:CanvasFile,canvas:string,revision:string):Index{
  const rows:Row[]=[],auto:Auto[]=[],title=file.meta.title;
  const seen=new Set<string>();
  for(const b of [...file.blocks,...file.sidebarAnswers??[]]){
    if(seen.has(b.id)||!['text','book','quote','ai-source'].includes(b.kind))continue;
    seen.add(b.id);
    const card=isCard(b)?b.knowledge:undefined;
    const g=b.kind==='text'?b.generation:undefined;
    const item=material(b,canvas,title);
    if(!item.text)continue;
    rows.push({canvas,block:b.id,title,text:card?item.text:item.text.slice(0,12000),kind:card?.kind,
      sources:card?.sources??item.sources,moved:card?.moved,date:card?.created??g?.createdAt??Date.parse(file.meta.updatedAt),ai:item.ai});
    const kind=g?.approach==='人物卡'?'people':g?.approach==='概念卡'?'concept':undefined;
    if(kind&&!card&&canvas!==HOME){
      // 仅识别用户明确生成的共读卡片。普通问答、手绘和个人笔记不推断类别。
      const sections=item.text.split(/(?=^##\s+)/m).filter(t=>/^##\s+/m.test(t));
      (sections.length?sections:[item.text]).forEach((s,i)=>{
        const text=s.trim().replace(/^##\s+/,'');
        if(text)auto.push({...item,kind,text,key:JSON.stringify([canvas,b.id,i])});
      });
    }
  }
  return {rows,auto,revision};
}
const cache=new Map<string,Index>();
let timer:number, queue=Promise.resolve();
function serialize<T>(task:()=>Promise<T>){
  const result=queue.then(task);
  queue=result.then(()=>{},()=>{});
  return result;
}
function schedule(){
  window.clearTimeout(timer);
  timer=window.setTimeout(()=>void rebuild().catch(fail),600);
}
export function startIndex(){
  if(library().ready)schedule();
  const unsub=useLibrary.subscribe((s,p)=>{
    if(s.ready&&!s.busy&&(!p.ready||p.busy||s.entries!==p.entries))schedule();
  });
  return ()=>{unsub();window.clearTimeout(timer)};
}
export function rebuild(force=false){
  return serialize(async()=>{
    patch({scanning:true});
    try{
      if(force){await saveNow();cache.clear()}
      const entries=(await listEntries()).filter(e=>!e.trashed&&inScope(e.id));
      const valid=new Set(entries.map(e=>e.id));
      for(const id of cache.keys())if(!valid.has(id))cache.delete(id);
      for(const e of entries){
        if(cache.get(e.id)?.revision===e.revision)continue;
        const file=await idbGet<CanvasFile>('doc:'+e.id);
        if(file)cache.set(e.id,indexFile(file,e.id,e.revision));
      }
      const all=[...cache.values()];
      const rows=all.flatMap(i=>i.rows);
      patch({rows,count:entries.filter(e=>e.id!==HOME).length,time:Date.now()});
      const c=state().config;
      const pending=all.flatMap(i=>i.auto).filter(i=>inScope(i.sources[0].canvas)&&
        (i.kind==='people'?c.people:c.concept));
      if(!pending.length)return;
      // 同一份共读结果只分发一次。移动、手工改名或删除后不再自动补回。
      const done=new Set(await idbGet<string[]>('kb:distributed'));
      const fresh=pending.filter(i=>!done.has(i.key));
      if(!fresh.length)return;
      await writeCards(fresh,HOME);
      for(const i of fresh)done.add(i.key);
      await idbSet('kb:distributed',[...done]);
      schedule();
    }finally{patch({scanning:false})}
  });
}
const box=(b:Block):Bounds=>({...b.pos,w:b.size.w,h:b.size.h==='auto'?240:b.size.h});
function inkBounds(file:CanvasFile):Bounds[]{
  const boxes:Bounds[]=[];
  for(const i of file.icons){
    if(i.attach.type!=='free')continue;
    const w=i.mark?.w??i.symbolSize??40,h=i.mark?.h??i.symbolHeight??w;
    boxes.push({x:i.attach.pos.x-w/2,y:i.attach.pos.y-h/2,w,h});
  }
  for(const e of file.edges){
    const points=[e.from.target,e.to.target].flatMap(t=>t.type==='point'?[t.pos]:[]);
    if(points.length===2)boxes.push(encompass([...points,...(e.points??[])].map(p=>({...p,w:1,h:1})),6));
  }
  return boxes;
}
function overlap(a:Bounds,b:Bounds){return a.x<b.x+b.w+12&&a.x+a.w+12>b.x&&a.y<b.y+b.h+12&&a.y+a.h+12>b.y}
function append(file:CanvasFile,item:Item & {kind:Kind}){
  const {kind,text}=item,c=state().config;
  const sources=c.link?item.sources:[];
  const title=titleOf(text);
  const old=file.blocks.find((b):b is Card=>isCard(b)&&b.knowledge.kind===kind&&
    (kind==='insight'||title.length>=96?docText(b.doc).trim()===text:normalized(docText(b.doc))===normalized(text)));
  if(old){
    const merged=unique([...old.knowledge.sources,...sources]);
    if(merged.length===old.knowledge.sources.length)return false;
    file.blocks[file.blocks.indexOf(old)]={...old,knowledge:{...old.knowledge,sources:merged}};
    return true;
  }
  const id=newId(),w=300,h=Math.min(230,Math.max(100,54+text.split('\n').reduce((sum,line)=>sum+Math.max(1,Math.ceil(line.length/15))*28,0)));
  const rects=file.blocks.map(box),ink=inkBounds(file);
  let x=64+kinds.indexOf(kind)*410,y=132;
  const group=c.group?[...file.groups].reverse().find(g=>g.knowledge===kind):undefined;
  const other=file.groups.filter(g=>g!==group);
  let extend=false;
  if(group){
    x=group.x+20;y=group.y+50;
    for(const r of [...rects,...ink].sort((a,b)=>a.y-b.y))if(overlap({x,y,w,h},r))y=r.y+r.h+20;
    const grown={...group,w:Math.max(group.w,w+40),h:Math.max(group.h,y+h+20-group.y)};
    extend=!other.some(r=>overlap(grown,r))&&!rects.some((r,i)=>!group.blockIds.includes(file.blocks[i].id)&&overlap(grown,r));
    if(extend)Object.assign(group,grown,{blockIds:[...group.blockIds,id]});
  }
  if(!extend){
    x=64+kinds.indexOf(kind)*410;y=132;
    for(const r of [...file.groups,...rects,...ink].sort((a,b)=>a.y-b.y)){
      if(overlap({x:x-20,y:y-50,w:w+40,h:h+70},r))y=r.y+r.h+88;
    }
    if(c.group)file.groups.push({id:newId(),name:names[kind],knowledge:kind,x:x-20,y:y-50,w:w+40,h:h+70,blockIds:[id],edgeIds:[],iconIds:[]});
  }
  file.blocks.push({kind:'text',id,pos:{x,y},size:{w,h},style:{fontSize:16,font:'kai'},doc:textDoc(text),
    knowledge:{kind,sources,created:Date.now(),ai:item.ai}});
  return true;
}
async function writeCards(items:(Item & {kind:Kind})[],target:string){
  // 用户已经把卡片移出默认画布时，只有唯一的同类同名目标才接收新的出处。
  if(target===HOME){
    const groups=new Map<string,typeof items>();
    const moved=state().rows.filter(r=>r.moved&&r.canvas!==HOME&&inScope(r.canvas));
    items=items.filter(i=>{
      if(i.kind==='insight'||titleOf(i.text).length>=96)return true;
      const matches=(r:Row)=>r.kind===i.kind&&normalized(r.text)===normalized(i.text);
      const found=moved.filter(matches);
      if(found.length!==1||state().rows.some(r=>r.canvas===HOME&&matches(r)))return true;
      const id=found[0].canvas;
      groups.set(id,[...groups.get(id)??[],i]);
      return false;
    });
    for(const [id,part] of groups)await writeCards(part,id);
    if(!items.length)return;
  }
  const edit=(file:CanvasFile)=>{
    let changed=false;
    for(const item of items)if(append(file,item))changed=true;
    return changed;
  };
  if(target===library().active){
    const file=store().toCanvasFile();
    file.blocks=[...file.blocks];file.groups=file.groups.map(g=>({...g}));
    if(edit(file)){
      useCanvasStore.setState({blocks:file.blocks,groups:file.groups,dirty:true});
      await saveNow();
    }
  }else await editOtherCanvas(target,target===HOME?emptyCanvasFile('知识库'):undefined,edit);
}
export async function saveCards(items:Item[],kind:Kind,target:string){
  await ensureSaved();
  await rebuild();
  await serialize(()=>writeCards(items.map(i=>({...i,kind})),target));
  await rebuild();
}
export async function openHome(){
  await ensureSaved();
  await rebuild();
  if(library().active!==HOME){
    patch({back:library().active});
    await serialize(()=>editOtherCanvas(HOME,emptyCanvasFile('知识库'),()=>!library().entries.some(e=>e.id===HOME)));
    await openCanvas(HOME);
    if(!store().layers.mine)store().toggleLayer('mine');
    const v=store().viewport;
    if(v.x===0&&v.y===0&&v.zoom===1)requestAnimationFrame(()=>{
      if(library().active===HOME)fitAll();
    });
  }
  panel();
}
export function related(a:Row,b:Row){
  return (a.canvas!==b.canvas||a.block!==b.block)&&a.sources.some(s=>b.sources.some(t=>s.canvas===t.canvas&&s.block===t.block));
}

export async function moveCards(target:string,title:string){
  const initial=store(),from=library().active;
  const pack=collect(initial.selection);
  if(!pack?.blocks.length||pack.blocks.some(b=>b.kind!=='text'||b.generation))throw Error('请选择知识卡片或普通文字笔记，可同时选中手绘和连线');
  const dest=target||newId();
  if(dest===from)throw Error('请选择其他画布');
  const ids=new Set(pack.blocks.map(b=>b.id));
  if(pack.group)ids.add(pack.group.id);
  const edgeIds=pack.edges.map(e=>e.id);
  const iconIds=pack.icons.map(i=>i.id);
  if(initial.annotations.some(({target:t})=>t.type==='edge'?edgeIds.includes(t.edgeId):
    t.type==='icon'?iconIds.includes(t.iconId):t.type!=='point'&&ids.has(t.blockId)))
    throw Error('所选内容含独立批注。为保留批注，请用收录保留原件');
  const external=initial.edges.some(e=>!edgeIds.includes(e.id)&&[e.from.target,e.to.target].some(t=>t.type!=='point'&&ids.has(t.blockId)));
  if(external)throw Error('选择范围外仍有连线，请一并选中相关卡片和连线，或使用收录保留原件');
  await serialize(async()=>{
    await editOtherCanvas(dest,target?undefined:emptyCanvasFile(title),file=>{
      const occupied=new Set([...file.blocks,...file.groups,...file.icons,...file.edges].map(b=>b.id));
      if([...ids,...edgeIds,...pack.icons.map(i=>i.id)].some(id=>occupied.has(id)))throw Error('目标已有相同对象，请检查后再移动');
      const left=Math.min(...pack.blocks.map(b=>b.pos.x),pack.group?.x??Infinity);
      const top=Math.min(...pack.blocks.map(b=>b.pos.y),pack.group?.y??Infinity);
      const delta={x:72-left,y:Math.max(16,...[...file.groups,...file.blocks.map(box),...inkBounds(file)].map(b=>b.y+b.h))+80-top};
      const moved=shifted(pack,delta);
      for(const b of moved.blocks)file.blocks.push(isCard(b)?{...b,knowledge:{...b.knowledge,moved:true}}:b);
      file.edges.push(...moved.edges);
      file.icons.push(...moved.icons);
      if(moved.group)file.groups.push(moved.group);
      return true;
    });
    // 目标写入成功后才移除原件。并发修改时宁可保留两份。
    const now=store();
    if(library().active!==from||library().busy||initial.blocks!==now.blocks||initial.groups!==now.groups||initial.edges!==now.edges||initial.icons!==now.icons)
      throw Error('原画布已变化，已在目标保存副本，原件保留');
    now.deleteItems({blockIds:pack.blocks.map(b=>b.id),edgeIds,iconIds});
    await saveNow();
  });
  await rebuild();
  return dest;
}

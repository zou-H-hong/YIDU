import { assetStore } from '../assets/assetStore';
import { routeEdge } from '../edges/edgeGeometry';
import { useCanvasStore } from '../store/canvasStore';
import { portNodes, translateEdge } from '../store/groups';
import type { Block, CanvasGroup, Edge, LogicIcon, Selection, Vec2, AnchorTarget, ProseMirrorJSON } from '../store/types';
import { newId } from '../utils/id';
import { boundsOf } from './groupBounds';
import { centerOf } from './coords';

type Items = {blocks:Block[]; edges:Edge[]; icons:LogicIcon[]; group?:CanvasGroup};
export type Bundle = Items & {assets:Map<string,Blob>; center:Vec2};

export function collect(selection:Selection):Bundle|undefined {
  const st=useCanvasStore.getState();
  const group=selection.type==='group'?st.groups.find(g=>g.id===selection.groupId):undefined;
  const ids=selection.type==='block'?selection:group;
  const blockIds=new Set(ids?.blockIds);
  const iconIds=new Set(selection.type==='icon'?[selection.iconId]:ids?.iconIds);
  const edgeIds=new Set(selection.type==='edge'?[selection.edgeId]:ids?.edgeIds);
  const blocks=st.blocks.filter(b=>blockIds.has(b.id));
  const edges:Edge[]=[];
  for(const e of st.edges){
    const a=e.from.target,b=e.to.target;
    if(a.type!=='point' && b.type!=='point' && blockIds.has(a.blockId) && blockIds.has(b.blockId))edgeIds.add(e.id);
    if(!edgeIds.has(e.id))continue;
    // 单独复制关联线时，未一同复制的外部端点落为自由坐标。
    const outside=(t:AnchorTarget)=>t.type!=='point' && !blockIds.has(t.blockId);
    if(outside(a)||outside(b)){
      const route=routeEdge(a,b,portNodes(st.blocks,st.groups),e);
      if(!route)continue;
      edges.push({...e,from:outside(a)?{target:{type:'point',pos:route.from.point}}:e.from,
        to:outside(b)?{target:{type:'point',pos:route.to.point}}:e.to});
    } else edges.push(e);
  }
  const icons=st.icons.filter(i=>iconIds.has(i.id) || (i.attach.type==='edge' && edgeIds.has(i.attach.edgeId)));
  if(!blocks.length&&!edges.length&&!icons.length)return;
  const assets=new Map<string,Blob>();
  for(const b of blocks){
    if(!('assetRef' in b))continue;
    for(const ref of [b.assetRef,b.kind==='video'?b.poster:undefined]){
      if(!ref)continue;
      const blob=assetStore.get(ref.path);
      if(!blob)return;
      assets.set(ref.path,blob);
    }
  }
  const box=group??boundsOf({blockIds:[...blockIds],edgeIds:[...edgeIds],iconIds:[...iconIds]},0);
  return {blocks,edges,icons,group,assets,center:box?centerOf(box):blocks[0]?.pos??{x:0,y:0}};
}

export function textDoc(text:string):ProseMirrorJSON {
  return {type:'doc',content:text.split(/\r\n?|\n/).map(line=>line?
    {type:'paragraph',content:[{type:'text',text:line}]}:{type:'paragraph'})};
}
export function docText(node:ProseMirrorJSON):string {
  if(typeof node.text==='string')return node.text;
  if(node.type==='hardBreak')return '\n';
  return Array.isArray(node.content)?node.content.map(docText).join(node.type==='doc'?'\n':''):'';
}
export function plainText(data:Bundle){
  return [...data.blocks.map(b=>b.kind==='text'?docText(b.doc):b.kind==='quote'?b.quote:
      'fileName' in b?b.fileName:b.kind==='image'?b.alt:'视频'),
    ...data.icons.map(i=>i.bookmark?.label??i.customGlyph),...data.edges.map(e=>e.label?.text)]
    .filter(Boolean).join('\n') || '画布选区';
}

export function shifted(items:Items,d:Vec2):Items{
  const move=(p:Vec2)=>({x:p.x+d.x,y:p.y+d.y});
  return {
    blocks:items.blocks.map(b=>({...b,pos:move(b.pos)})),
    icons:items.icons.map(i=>i.attach.type==='free'?{...i,attach:{type:'free',pos:move(i.attach.pos)}}:i),
    edges:items.edges.map(e=>translateEdge(e,d)),
    group:items.group?{...items.group,...move(items.group)}:undefined,
  };
}

// 每次粘贴单独生成一套身份，标注、书籍、文字锚点和线端共享同一映射。
export function duplicate(data:Bundle,delta:Vec2):Items {
  const st=useCanvasStore.getState();
  const ids=new Map<string,string>();
  function renew(id:string){
    if(!ids.has(id))ids.set(id,newId());
    return ids.get(id)!;
  }
  const paths=new Map<string,string>();
  for(const [path,blob] of data.assets){
    const existing=assetStore.get(path);
    const ref=existing && existing!==blob ? assetStore.makePath(path.split('.').pop()!) : path;
    if(existing!==blob)assetStore.put(ref,blob);
    paths.set(path,ref);
  }
  function anchors(node:ProseMirrorJSON) {
    if(Array.isArray(node.marks))for(const mark of node.marks){
      if(mark.type==='anchor' && mark.attrs?.id)mark.attrs.id=renew(mark.attrs.id);
    }
    if(Array.isArray(node.content))node.content.forEach(anchors);
  }
  const blockIds=new Set(data.blocks.map(b=>b.id));
  const items=structuredClone({blocks:data.blocks,icons:data.icons,edges:data.edges,group:data.group});
  const blocks=items.blocks.map((b):Block=>{
    b.id=renew(b.id);
    if('assetRef' in b)b.assetRef.path=paths.get(b.assetRef.path)!;
    if(b.kind==='video' && b.poster)b.poster.path=paths.get(b.poster.path)!;
    if(b.kind==='image')b.regions?.forEach(r=>{r.id=renew(r.id)});
    if(b.kind==='text'){
      anchors(b.doc);
      // 普通复制保留正文，不把副本再次作为 AI 回答和定位标记。
      delete b.generation;
    }
    if(b.kind==='book')for(const ann of b.annotations){
      ann.id=renew(ann.id);
      ann.quoteBlockId=ann.quoteBlockId && blockIds.has(ann.quoteBlockId)?renew(ann.quoteBlockId):undefined;
    }
    if(b.kind==='quote'){
      if(blockIds.has(b.bookBlockId)){
        b.bookBlockId=renew(b.bookBlockId);
        b.annotationId=renew(b.annotationId);
      } else if(!st.getBlock(b.bookBlockId)){
        // 跨画布只粘贴了引文时，保留原文与出处，避免不可用的回跳按钮。
        return {kind:'text',id:b.id,pos:b.pos,size:b.size,doc:textDoc([b.quote,b.note,
          [b.source.bookName,b.source.chapterTitle,b.source.pageLabel].filter(Boolean).join(' · ')].filter(Boolean).join('\n'))};
      }
    }
    if(b.kind==='ai-source'){b.status='error';b.chunkCount=0;b.errorText='副本尚未建立索引';}
    return b;
  });
  for(const e of items.edges){
    e.id=renew(e.id);
    for(const t of [e.from.target,e.to.target]){
      if(t.type==='point')continue;
      t.blockId=renew(t.blockId);
      if(t.type==='text')t.anchorId=renew(t.anchorId);
      if(t.type==='image-region')t.regionId=renew(t.regionId);
    }
    e.annotationIds=[];
  }
  for(const i of items.icons){
    i.id=renew(i.id);
    if(i.attach.type==='edge')i.attach.edgeId=renew(i.attach.edgeId);
  }
  const g=items.group;
  if(g){
    g.id=renew(g.id);
    g.blockIds=g.blockIds.map(renew);
    g.iconIds=g.iconIds.map(renew);
    g.edgeIds=g.edgeIds.map(renew);
  }
  const copies=shifted({...items,blocks},delta);
  const selection:Selection=g?{type:'group',groupId:g.id}:
    !blocks.length && !items.edges.length && items.icons.length===1 ? {type:'icon',iconId:items.icons[0].id}:
    !blocks.length && !items.icons.length && items.edges.length===1 ? {type:'edge',edgeId:items.edges[0].id}:
    {type:'block',blockIds:blocks.map(b=>b.id),iconIds:items.icons.map(i=>i.id),
      edgeIds:items.edges.filter(e=>e.kind==='annot').map(e=>e.id)};
  useCanvasStore.setState({selection,editingBlockId:null,dirty:true,
    blocks:[...st.blocks,...copies.blocks],icons:[...st.icons,...copies.icons],edges:[...st.edges,...copies.edges],
    groups:copies.group?[...st.groups,copies.group]:st.groups});
  return copies;
}

export function moveCopies(origin:Items,delta:Vec2){
  const moved=shifted(origin,delta);
  function replace<T extends {id:string}>(all:T[],changes:T[]){
    if(!changes.length)return all;
    const lookup=new Map(changes.map(item=>[item.id,item]));
    return all.map(item=>lookup.get(item.id)??item);
  }
  useCanvasStore.setState(st=>({dirty:true,blocks:replace(st.blocks,moved.blocks),
    icons:replace(st.icons,moved.icons),edges:replace(st.edges,moved.edges),
    groups:moved.group?replace(st.groups,[moved.group]):st.groups}));
}

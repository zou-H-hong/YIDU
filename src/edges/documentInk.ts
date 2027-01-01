import {useMemo} from 'react';
import {bookColor} from '../reader/documents';
import {useCanvasStore} from '../store/canvasStore';
import type {AnchorTarget,Block,CanvasGroup,Edge} from '../store/types';

// 只沿有方向的 AI 端口、引用来源、组成员传播。浮空的人工标注不建立归属。
// 每个节点最多经历「无来源 → 单本书 → 多本书」，环路也会停止。
export function documentInks(blocks:Block[],groups:CanvasGroup[],edges:Edge[]){
  const books=new Map<string,string>();
  const origins=new Map<string,string|null>();
  const children=new Map<string,string[]>();
  const queue:string[]=[];
  function merge(id:string,book:string|null){
    const prev=origins.get(id);
    if(prev===null||prev===book)return;
    origins.set(id,prev===undefined?book:null);
    queue.push(id);
  }
  function link(from:string,to:string){
    const list=children.get(from);
    if(list)list.push(to);else children.set(from,[to]);
  }
  const fixed=new Set<string>();
  for(const block of blocks){
    if(block.kind==='book'){
      books.set(block.id,bookColor(block));
      merge(block.id,block.id);
      fixed.add(block.id);
    }else if(block.kind==='quote'){
      const id=block.bookBlockId;
      if(!books.has(id))books.set(id,bookColor({id,accent:block.accent}));
      merge(block.id,id);
      fixed.add(block.id);
    }else if(block.kind==='text'&&block.generation){
      // 兼容没有记录引用列表的旧回答。
      for(const item of block.generation.sources??[])link(item.id,block.id);
    }
  }
  for(const group of groups)for(const id of group.blockIds)link(id,group.id);
  for(const edge of edges){
    const a=edge.from.target,b=edge.to.target;
    if(edge.kind==='ai'&&a.type!=='point'&&b.type!=='point'&&!fixed.has(b.blockId))link(a.blockId,b.blockId);
  }
  for(const id of queue){
    for(const dest of children.get(id)??[])merge(dest,origins.get(id)!);
  }
  return (from:AnchorTarget,to?:AnchorTarget)=>{
    const origin=from.type==='point'?undefined:origins.get(from.blockId);
    if(origin!==undefined)return origin===null?undefined:books.get(origin);
    // 反向拉到文档或摘录时也能识别来源，但不替普通目标推断归属。
    if(to&&to.type!=='point'&&fixed.has(to.blockId))return books.get(origins.get(to.blockId)!);
  };
}

export function useDocumentInk(){
  const blocks=useCanvasStore(s=>s.blocks);
  const groups=useCanvasStore(s=>s.groups);
  const edges=useCanvasStore(s=>s.edges);
  const answers=useCanvasStore(s=>s.sidebarAnswers);
  return useMemo(()=>documentInks([...blocks,...answers],groups,edges),[blocks,groups,edges,answers]);
}

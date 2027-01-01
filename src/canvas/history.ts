import { create } from 'zustand';
import { useCanvasStore } from '../store/canvasStore';
import { useReaderStore } from '../reader/readerStore';
import { useConnectStore } from '../edges/connectStore';
import type { Block, CanvasFile, Selection } from '../store/types';

type State = ReturnType<typeof useCanvasStore.getState>;
type Frame = Pick<CanvasFile,'blocks'|'edges'|'icons'|'groups'|'annotations'> & {selection:Selection};
const frame = ({blocks,edges,icons,groups,annotations,selection}:State):Frame =>
  ({blocks,edges,icons,groups,annotations,selection});

// 复用未改动的对象和附件。视角、打开的面板和自动保存状态不随撤销回退。
const past:Frame[] = [], future:Frame[] = [];
export const useHistory = create<{undo:boolean;redo:boolean}>(()=>({undo:false,redo:false}));
function notify() {
  useHistory.setState({undo:past.length>0,redo:future.length>0});
}

let replaying=false;
let gesture:{released?:boolean;redo?:Frame[]}|undefined, batch:object|undefined, last:object|undefined;
let editing:string|undefined, freshText:string|undefined;
function reset(){
  past.length=future.length=0;
  gesture=batch=last=editing=freshText=undefined;
  notify();
}

function automatic(b:Block, old:Block) {
  if(b===old)return true;
  if(b.id!==old.id || b.pos!==old.pos || b.style!==old.style)return false;
  if(b.kind==='text' && old.kind==='text' && b.freeText)return b.doc===old.doc;
  if(b.size!==old.size)return false;
  if(b.kind==='book' && old.kind==='book')return b.annotations===old.annotations && b.accent===old.accent;
  return b.kind==='ai-source' && old.kind==='ai-source' && b.rawText===old.rawText;
}
function preserveProgress(blocks:Block[],current:Block[]) {
  const byId=new Map(current.map(b=>[b.id,b]));
  return blocks.map(b=>{
    const now=byId.get(b.id);
    if(b.kind==='book' && now?.kind==='book' && b.position!==now.position)return {...b,position:now.position};
    if(b.kind==='ai-source' && now?.kind==='ai-source')
      return {...b,status:now.status,chunkCount:now.chunkCount,indexModel:now.indexModel,errorText:now.errorText};
    return b;
  });
}

function restore(target:Frame){
  const st=useCanvasStore.getState();
  replaying=true;
  try {
    useConnectStore.getState().cancel();
    useCanvasStore.setState({...target,blocks:preserveProgress(target.blocks,st.blocks),editingBlockId:null,dirty:true});
    if(target.blocks!==st.blocks)useReaderStore.getState().bumpAnnotations();
  } finally {
    replaying=false;
    last=editing=freshText=batch=undefined;
    notify();
  }
}
export function cancelGesture(){
  if(!gesture || last!==gesture)return;
  const original=past.pop();
  future.push(...gesture.redo??[]);
  if(original)restore(original);
}
export function stepHistory(direction:'undo'|'redo'){
  const [from,to]=direction==='undo'?[past,future]:[future,past];
  const target=from.pop();
  if(!target)return;
  to.push(frame(useCanvasStore.getState()));
  restore(target);
}

function record(s:State,p:State){
  if(replaying)return;
  if(s.editingBlockId!==p.editingBlockId){
    editing=s.editingBlockId===freshText ? freshText : undefined;
    freshText=undefined;
  }
  const onlyBlocks=s.groups===p.groups && s.edges===p.edges && s.icons===p.icons && s.annotations===p.annotations;
  if(onlyBlocks && s.blocks===p.blocks)return;
  if(!s.dirty){reset();return;}
  if(onlyBlocks && s.blocks.length===p.blocks.length && s.blocks.every((b,i)=>automatic(b,p.blocks[i])))return;

  // 同一次拖动、同一轮输入、同步创建的引文卡和书内标注均只占一步。
  const id=s.editingBlockId;
  const textEdit=id && onlyBlocks && s.blocks.length===p.blocks.length && s.blocks.some((b,i)=>
    b.id===id && b.kind==='text' && p.blocks[i].kind==='text' && b.doc!==p.blocks[i].doc);
  const added=onlyBlocks && s.blocks.length===p.blocks.length+1 ? s.blocks.at(-1) : undefined;
  const before=past.at(-1);
  if(textEdit && editing===id)return;
  // 空白的自由文字会在退出编辑时被清理，不留下看不见的撤销步骤。
  if(before && !future.length && p.blocks.length===s.blocks.length+1){
    const removed=p.blocks.find((b,i)=>s.blocks[i]?.id!==b.id);
    if(removed?.kind==='text' && removed.freeText && Array.isArray(removed.doc.content) &&
        !removed.doc.content.some(n=>n.content?.length)){
      if(before.blocks.length===s.blocks.length && before.blocks.every((b,i)=>b===s.blocks[i]) &&
          before.icons===s.icons && before.annotations===s.annotations){
        past.pop();last=editing=undefined;notify();return;
      }
      // 清空已有文字后，撤销应直接回到有内容的状态。
      if(before.blocks.some(b=>b.id===removed.id && b.kind==='text' && b.doc!==removed.doc))return;
    }
  }
  editing=textEdit ? id : undefined;
  freshText=added?.kind==='text' ? added.id : undefined;
  if(!batch){
    batch={};
    queueMicrotask(()=>{batch=freshText=undefined});
  }
  const token=gesture??batch;
  if(last===token)return;
  last=token;
  if(gesture && future.length)gesture.redo=future.slice();
  past.push(frame(p));
  if(past.length>100)past.shift();
  future.length=0;
  notify();
}

// 画布根节点按文件 ID 重新挂载，每张画布的撤销范围仅限本次打开。
export function observeHistory(){
  reset();
  const unsubscribe=useCanvasStore.subscribe(record);
  const start=()=>{gesture={}};
  const end=()=>{
    const current=gesture;
    if(current)current.released=true;
    // 让松手后的群组边界检测与本次拖动合并。
    requestAnimationFrame(()=>setTimeout(()=>{if(gesture===current)gesture=undefined},0));
  };
  const separate=()=>{gesture=undefined};
  const onKey=()=>{if(gesture?.released)separate()};
  window.addEventListener('pointerdown',start,true);
  window.addEventListener('pointerup',end,true);
  window.addEventListener('pointercancel',end,true);
  window.addEventListener('keydown',onKey,true);
  window.addEventListener('blur',separate);
  return ()=>{
    unsubscribe();
    window.removeEventListener('pointerdown',start,true);
    window.removeEventListener('pointerup',end,true);
    window.removeEventListener('pointercancel',end,true);
    window.removeEventListener('keydown',onKey,true);
    window.removeEventListener('blur',separate);
    reset();
  };
}

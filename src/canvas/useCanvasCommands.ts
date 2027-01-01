import {openWeb} from '../reader/WebImport';
import { useLayoutEffect, useRef } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import { useConnectStore } from '../edges/connectStore';
import { useLibrary } from '../storage/useAutosave';
import type { Selection, Vec2 } from '../store/types';
import { newId } from '../utils/id';
import { area } from './CanvasNavigation';
import { centerOf, screenToWorld, worldToScreen } from './coords';
import { collect, duplicate, moveCopies, plainText, textDoc, type Bundle } from './duplicate';
import { observeHistory, stepHistory, cancelGesture } from './history';
import { useEscape } from './escape';
import { measureMembers } from './groupBounds';

const store=useCanvasStore.getState;
const mime='application/x-text-canvas-selection';
// 系统剪贴板只放可读文字和当前会话的索引，附件和结构留在本地内存。
let copied:{key:string;data:Bundle;count:number;canvas:string}|undefined;
function nativeTarget(e:Event){
  const el=e.target;
  return e.defaultPrevented || useLibrary.getState().busy || (el instanceof Element &&
    !!el.closest('dialog,input,textarea,select,[contenteditable=true],.reader-panel,.ai-sidebar,.ai-settings,.library-panel'));
}
function targetSelection(el:Element):Selection|undefined {
  if(el.closest('button,input,textarea,video,.block-toolbar,.selection-toolbar,.block-port,.block-resize,.resize-handle,.edge-toolbar,.edge-endpoint,.edge-point,.edge-delete,.edge-add-point,[data-group-side],[data-corner],.is-editing'))return;
  const hit=el.closest<HTMLElement>('[data-block-id],[data-icon-id],[data-edge-id],[data-group-id]')?.dataset;
  if(!hit)return;
  const {blockId,iconId,edgeId,groupId}=hit;
  const sel=store().selection;
  if(sel.type==='block' && (blockId && sel.blockIds.includes(blockId) || iconId && sel.iconIds?.includes(iconId) ||
      edgeId && sel.edgeIds?.includes(edgeId)))return sel;
  if(blockId)return {type:'block',blockIds:[blockId]};
  if(groupId)return {type:'group',groupId};
  if(edgeId)return {type:'edge',edgeId};
  if(iconId)return {type:'icon',iconId};
}

export function useCanvasCommands(cancelTool:()=>void){
  const reset=useRef(cancelTool);
  reset.current=cancelTool;
  const drag=useRef<{id:number;start:Vec2;data:Bundle;copy:boolean;items?:ReturnType<typeof duplicate>}|null>(null);
  const cancel=()=>{
    if(!drag.current)return false;
    if(drag.current.items)cancelGesture();
    drag.current=null;
  };
  useEscape(true,62,cancel);
  useLayoutEffect(observeHistory,[]);
  useLayoutEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if(!(e.metaKey||e.ctrlKey) || e.altKey || e.isComposing || nativeTarget(e) || store().editingBlockId)return;
      const k=e.key.toLowerCase();
      if(k!=='d' && k!=='z' && k!=='y')return;
      if(k==='d' && e.shiftKey)return;
      e.preventDefault();
      if(drag.current)return;
      if(k==='d'){
        const data=collect(store().selection);
        if(!data)return;
        reset.current();
        const d=24/store().viewport.zoom;
        duplicate(data,{x:d,y:d});
      } else {
        reset.current();
        stepHistory(k==='y'||e.shiftKey?'redo':'undo');
      }
    };
    const copy=(e:ClipboardEvent)=>{
      if(!e.clipboardData || nativeTarget(e) || store().editingBlockId || !window.getSelection()?.isCollapsed)return;
      const data=collect(store().selection);
      if(!data)return;
      copied={key:newId(),data,count:0,canvas:useLibrary.getState().active};
      e.preventDefault();
      e.clipboardData.setData('text/plain',plainText(data));
      e.clipboardData.setData(mime,copied.key);
    };
    const paste=(e:ClipboardEvent)=>{
      const clip=e.clipboardData;
      if(!clip || nativeTarget(e) || store().editingBlockId || drag.current)return;
      const st=store(), vp=st.viewport, view=area();
      const center=screenToWorld(centerOf(view),vp);
      const data=copied && clip.getData(mime)===copied.key ? copied : undefined;
      const files=Array.from(clip.files).filter(f=>f.type.startsWith('image/'));
      const text=clip.getData('text/plain');
      const uri=clip.getData('text/uri-list').split(/\r?\n/).find(s=>/^https?:/i.test(s));
      if(!data && !files.length && !text.trim()&&!uri)return;
      e.preventDefault();
      reset.current();
      if(!st.layers.mine)st.toggleLayer('mine');
      if(!data&&/^https?:\/\/[^\s]+$/i.test(uri||text.trim())){
        openWeb({url:uri||text.trim(),clip:{html:clip.getData('text/html'),images:files,text:uri&&text.trim()!==uri?text:''},pos:{x:center.x-110,y:center.y-50}});return;
      }
      if(data){
        const p=data.data.center;
        const screen=worldToScreen(p,vp);
        const nearby=data.canvas===useLibrary.getState().active && screen.x>=view.x && screen.y>=view.y &&
          screen.x<view.x+view.w-32 && screen.y<view.y+view.h-32;
        const d=24*(data.count++%8+(nearby?1:0))/vp.zoom;
        duplicate(data.data,{x:d+(nearby?0:center.x-p.x),y:d+(nearby?0:center.y-p.y)});
      } else {
        const blockIds=files.length ? files.map((f,i)=>st.addFileAsBlock(f,f.name||'粘贴图片.png',
          {x:center.x-140+28*i,y:center.y-80+28*i})) :
          [st.addTextBlock({x:center.x-160,y:center.y-30},textDoc(text))];
        st.setSelection({type:'block',blockIds});
      }
    };
    window.addEventListener('keydown',key);
    window.addEventListener('copy',copy);
    window.addEventListener('paste',paste);
    return ()=>{
      window.removeEventListener('keydown',key);
      window.removeEventListener('copy',copy);
      window.removeEventListener('paste',paste);
    };
  },[]);

  function start(e:React.PointerEvent){
    if(e.button!==0 || useConnectStore.getState().mode!=='none')return false;
    const sel=targetSelection(e.target as Element);
    // 框选文字、标记与自由线后，从任一成员拖动整份选区。
    const mixed=sel?.type==='block' && (sel.iconIds?.length || sel.edgeIds?.length);
    if(!e.altKey && (!mixed || e.shiftKey))return false;
    const data=sel && collect(sel);
    if(!data)return false;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current={id:e.pointerId,start:{x:e.clientX,y:e.clientY},data,copy:e.altKey};
    return true;
  }
  function move(e:React.PointerEvent){
    const d=drag.current;
    if(!d || d.id!==e.pointerId)return false;
    const dx=e.clientX-d.start.x,dy=e.clientY-d.start.y;
    if(!d.items && Math.hypot(dx,dy)<4)return true;
    const zoom=store().viewport.zoom;
    if(!d.items)d.items=d.copy?duplicate(d.data,{x:0,y:0}):d.data;
    moveCopies(d.items,{x:dx/zoom,y:dy/zoom});
    return true;
  }
  function end(e:React.PointerEvent){
    if(!move(e))return false;
    const d=drag.current!;
    if(!d.copy && d.items && store().groups.length){
      const ids=new Set([...d.items.blocks,...d.items.icons,...d.items.edges].map(item=>item.id));
      const active=useLibrary.getState().active;
      requestAnimationFrame(()=>{
        if(active===useLibrary.getState().active)
          store().releaseOutside(new Map([...measureMembers()].filter(([id])=>ids.has(id))));
      });
    }
    drag.current=null;
    return true;
  }
  return {start,move,end,cancel};
}

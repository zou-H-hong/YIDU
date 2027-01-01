import {create} from 'zustand';
import {useLibrary} from '../storage/useAutosave';
import {useCanvasStore} from '../store/canvasStore';
import type {Excerpt} from './branch';

export type Picked={id:string;excerpt?:Excerpt};
export const pickKey=({id,excerpt:e}:Picked)=>JSON.stringify([id,e?.section,e?.from,e?.to,e?.text]);

// 临时书签只属于当前标签页和画布。块保留引用，划词保留当时选中的原文。
const shelf=create<{canvas:string;items:Picked[]}>(()=>({canvas:'',items:[]}));
const key=(canvas:string)=>'text-canvas.held.'+canvas;
export function restoreShelf(canvas:string){
  if(canvas===shelf.getState().canvas)return;
  let items:Picked[]=[];
  try{
    const data=JSON.parse(sessionStorage.getItem(key(canvas))??'[]');
    if(Array.isArray(data))items=data.filter(p=>typeof p?.id==='string'&&useCanvasStore.getState().getBlock(p.id)&&(!p.excerpt||typeof p.excerpt.text==='string'));
  }catch{/* 无法访问会话存储时仍可在当前画布暂存。 */}
  shelf.setState({canvas,items});
}
export function replaceShelf(items:Picked[]){
  const canvas=useLibrary.getState().active;
  shelf.setState({canvas,items});
  try{
    if(items.length)sessionStorage.setItem(key(canvas),JSON.stringify(items));
    else sessionStorage.removeItem(key(canvas));
  }catch{/* 配额不足时保留内存中的选择。 */}
}
const listeners=new Set<()=>void>();
export function onHold(open:()=>void){
  listeners.add(open);
  return ()=>{listeners.delete(open)};
}
export function hold(picks:Picked[]){
  restoreShelf(useLibrary.getState().active);
  const blocks=picks.filter(p=>useCanvasStore.getState().getBlock(p.id));
  if(!blocks.length)return;
  const all=[...shelf.getState().items,...blocks];
  replaceShelf([...new Map(all.map(p=>[pickKey(p),p])).values()]);
  listeners.forEach(open=>open());
}
export function useHeld(){
  const active=useLibrary(s=>s.active);
  const state=shelf();
  return state.canvas===active?state.items:[];
}

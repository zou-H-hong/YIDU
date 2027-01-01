import { useLayoutEffect, useRef, useState } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import type { Block, LogicIcon } from '../store/types';
import { area } from './CanvasNavigation';
import { focusAt } from './coords';

const digits='零壹贰叁肆伍陆柒捌玖';
function numeral(n:number):string {
  if(n<10)return digits[n];
  if(n>=1000)return Array.from(String(n),d=>digits[Number(d)]).join('').slice(0,6);
  const unit=n>=100?100:10;
  const rest=n%unit;
  return (n<20?'':digits[Math.floor(n/unit)])+(unit===100?'佰':'拾')+
    (rest ? (unit===100&&rest<10?'零':unit===100&&rest<20?'壹':'')+numeral(rest) : '');
}

export function nextBookmark(icons:LogicIcon[],blocks:Block[]=useCanvasStore.getState().blocks) {
  const ai=blocks.reduce((n,b)=>b.kind==='text'?Math.max(n,b.generation?.bookmark.number??0):n,0);
  const number=icons.reduce((n,icon)=>Math.max(n,icon.bookmark?.number??0),ai)+1;
  return {number,label:numeral(number)};
}

// 按屏幕高度放置刻度，离屏标记靠近对应边缘。前后各扫一次，避免相邻圆点重叠。
function spread(positions:number[],height:number) {
  const gap=34;
  const available=Math.max(height,positions.length*gap);
  const result:number[]=[];
  for(const y of positions)result.push(Math.max(y,(result.at(-1)??-gap/2)+gap));
  let max=available-gap/2;
  for(let i=result.length-1;i>=0;i--){
    result[i]=Math.min(max,result[i]);
    max=result[i]-gap;
  }
  return result;
}

export function MarkerRail({onJump}:{onJump:()=>void}){
  const icons=useCanvasStore(s=>s.icons);
  const blocks=useCanvasStore(s=>s.blocks);
  const layers=useCanvasStore(s=>s.layers);
  const vp=useCanvasStore(s=>s.viewport);
  const selected=useCanvasStore(s=>s.selection.type==='icon'?s.selection.iconId:s.selection.type==='block'?s.selection.blockIds[0]:null);
  const bar=useRef<HTMLElement>(null);
  const [frame,resize]=useState({height:0,top:0});
  const items=[...(layers.mine?icons:[]).flatMap(icon=>icon.bookmark && icon.attach.type==='free'
    ? [{id:icon.id,ai:false,label:icon.bookmark.label,title:icon.bookmark.label,x:icon.attach.pos.x+17,y:icon.attach.pos.y+17}] : []),
    ...(layers.ai?blocks:[]).flatMap(b=>b.kind==='text' && b.generation ?
      [{id:b.id,ai:true,label:b.generation.bookmark.label,title:'AI · '+b.generation.prompt,x:b.pos.x+b.size.w/2,y:b.pos.y+42}] : [])]
    .sort((a,b)=>a.y-b.y||a.x-b.x);
  const shown=items.length>0;
  useLayoutEffect(()=>{
    const el=bar.current;
    if(!el)return;
    const read=()=>{const r=el.getBoundingClientRect();resize({height:r.height,top:r.top})};
    read();
    const observer=new ResizeObserver(read);
    observer.observe(el);
    return ()=>observer.disconnect();
  },[shown]);
  useLayoutEffect(()=>{
    const rail=bar.current;
    if(!rail || !selected || rail.scrollHeight<=rail.clientHeight)return;
    const active=rail.querySelector<HTMLElement>('[aria-current="true"]');
    if(active)active.scrollIntoView({block:'nearest'});
  },[selected,shown,frame.height]);
  if(!shown)return null;
  const projected=items.map(item=>item.y*vp.zoom+vp.y-frame.top);
  const marks=spread(projected,frame.height);
  const tick=vp.zoom*16*2**Math.floor(Math.log2(1/vp.zoom)+.5);
  return <nav ref={bar} className="marker-rail" aria-label="定位标记">
    <div className="marker-ruler" style={{minHeight:items.length*34,
      backgroundSize:`6px ${tick}px, 11px ${tick*5}px`,
      backgroundPosition:`right ${vp.y-frame.top}px, right ${vp.y-frame.top}px`}}>
      {items.map((item,i)=>{
        const off=projected[i]<0?'above':projected[i]>frame.height?'below':'';
        return <button key={item.id} data-marker-id={item.id} className={off+(item.ai?' ai-mark':'')} aria-current={selected===item.id}
          style={{top:marks[i]}} aria-label={'跳到标记 '+item.label} title={item.title}
          onClick={()=>{
            onJump();
            const st=useCanvasStore.getState();
            st.setEditingBlock(null);
            st.setSelection(item.ai?{type:'block',blockIds:[item.id]}:{type:'icon',iconId:item.id});
            st.setViewport(focusAt(area(),item,st.viewport.zoom));
          }}>
          {Array.from(item.label)[0]}
        </button>;
      })}
    </div>
  </nav>;
}

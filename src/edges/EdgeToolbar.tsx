import { useCanvasStore } from '../store/canvasStore';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Edge, LineCap } from '../store/types';
import { useEscape } from '../canvas/escape';
import { DockIcon } from '../canvas/DockIcon';
import { useConnectStore } from './connectStore';
import { capInk, capNames } from './LineInk';

const colors = [
  ['墨黑', '#2b2620'], ['青绿', '#437870'], ['靛蓝', '#2d5fa8'],
  ['赭黄', '#b87d1a'], ['赭红', '#b56440'],
] as const;
const widths = [['细线', 1.25], ['轻线', 1.5], ['标准线', 2], ['粗线', 3]] as const;

function CapSample({cap, start}: {cap:LineCap; start:boolean}) {
  const marker = capInk(cap, {x:start?5:23,y:9}, start?Math.PI:0, 'currentColor', 1.45, 36);
  return <svg width="28" height="18" aria-hidden="true">
    <path d="M5 9H23" stroke="currentColor" strokeWidth="1.5"/>
    {marker.d && <path {...marker} />}
  </svg>;
}

function CapPicker({start, value, change}: {start:boolean; value:LineCap; change:(cap:LineCap)=>void}) {
  const [open,setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const name = start ? '起点' : '终点';
  useEscape(open,65,()=>setOpen(false));
  useEffect(()=>{
    if(!open)return;
    const close=(e:PointerEvent)=>{ if(!root.current?.contains(e.target as Node))setOpen(false) };
    window.addEventListener('pointerdown',close,true);
    return ()=>window.removeEventListener('pointerdown',close,true);
  },[open]);
  return <div className="cap-picker" ref={root}>
    <button title={name+' · '+capNames[value]} aria-label={name+'样式'} aria-expanded={open}
      onClick={()=>setOpen(!open)}>
      <CapSample cap={value} start={start}/><DockIcon name="down"/>
    </button>
    {open && <div className="cap-menu" role="group" aria-label={name}>
      <span>{name}</span>
      {(Object.keys(capNames) as LineCap[]).map(cap=><button key={cap} data-cap={cap}
        aria-pressed={value===cap} onClick={()=>{change(cap);setOpen(false)}}>
        <CapSample cap={cap} start={start}/>{capNames[cap]}
      </button>)}
    </div>}
  </div>;
}

// 用屏幕坐标量测可见部分，工具栏保持固定字号，避开线上的编辑手柄。
function useFloatingStyleBar(target?:string){
  const ref=useRef<HTMLDivElement>(null);
  useCanvasStore(s=>target?s.viewport:null);
  useLayoutEffect(()=>{
    const bar=ref.current,dock=bar?.closest('.canvas-dock'),zone=bar?.closest('.dock-zone');
    if(!bar||!dock||!zone||!target)return;
    const position=()=>{
      const object=document.querySelector(target);
      if(!object){bar.hidden=true;return}
      const controls=object.querySelectorAll('[data-edge-kind],.edge-delete,.edge-add-point,.edge-endpoint,.edge-point,.edge-label,.edge-start,.edge-arrow');
      const rects=controls.length?Array.from(controls,el=>el.getBoundingClientRect()):[object.getBoundingClientRect()];
      const dockBox=dock.getBoundingClientRect(),bounds=zone.getBoundingClientRect();
      const minX=bounds.left+6,maxX=bounds.right-6;
      const topBar=document.querySelector('.top-bar')?.getBoundingClientRect();
      const minY=(topBar?.bottom??0)+8,maxY=dockBox.top-9;
      const left=Math.max(minX,Math.min(...rects.map(r=>r.left)));
      const right=Math.min(maxX,Math.max(...rects.map(r=>r.right)));
      const top=Math.max(minY,Math.min(...rects.map(r=>r.top)));
      const bottom=Math.min(maxY,Math.max(...rects.map(r=>r.bottom)));
      bar.hidden=right<left||bottom<top;
      if(bar.hidden)return;
      const w=bar.offsetWidth,h=bar.offsetHeight;
      const gap=14;
      let x=(left+right-w)/2,y=top-h-gap;
      if(y<minY){
        if(bottom+gap+h<=maxY)y=bottom+gap;
        else if(right+gap+w<=maxX||left-w-gap>=minX){
          x=right+gap+w<=maxX?right+gap:left-w-gap;
          y=(top+bottom-h)/2;
        }else y=top-minY>=maxY-bottom?minY:maxY-h;
      }
      x=Math.max(minX,Math.min(maxX-w,x));
      y=Math.max(minY,Math.min(maxY-h,y));
      bar.style.left=(x-dockBox.left-dock.clientLeft)+'px';
      bar.style.top=(y-dockBox.top-dock.clientTop)+'px';
      bar.dataset.below=String(y-minY<215&&maxY-y-h>y-minY);
      bar.style.setProperty('--cap-room',Math.max(64,Math.max(y-minY,maxY-y-h)-10)+'px');
    };
    position();
    const observer=new ResizeObserver(position);
    observer.observe(zone);observer.observe(dock);
    window.addEventListener('resize',position);
    return ()=>{observer.disconnect();window.removeEventListener('resize',position)};
  });
  return ref;
}


export function EdgeToolbar() {
  const edge = useCanvasStore(s => {
    const selection = s.selection;
    if (!s.layers.mine || selection.type !== 'edge') return;
    return s.edges.find(e => e.id === selection.edgeId && e.kind === 'annot');
  });
  const updateEdge = useCanvasStore(s => s.updateEdge);
  const icon = useCanvasStore(s => {
    const sel = s.selection;
    if (s.layers.mine && sel.type === 'icon') return s.icons.find(i => i.id === sel.iconId);
  });
  const updateIcon = useCanvasStore(s => s.updateIcon);
  const pen = useConnectStore(s=>s.mode==='free-ready' ? s.pen : undefined);
  const setPen = useConnectStore(s=>s.setPen);
  const line = pen ?? edge?.style;
  const style = line ?? icon?.mark?.style;
  const target=pen?undefined:edge?'[data-edge-id="'+CSS.escape(edge.id)+'"]':
    icon?.mark?'[data-icon-id="'+CSS.escape(icon.id)+'"]':undefined;
  const bar=useFloatingStyleBar(target);
  if (!style) return null;
  const setStyle = (patch: Partial<Edge['style']>) => {
    if (pen) setPen(patch);
    else if (edge) updateEdge(edge.id, { style: { ...edge.style, ...patch },
      directed: patch.endCap ? ['arrow','triangle'].includes(patch.endCap) : edge.directed });
    else if (icon?.mark) updateIcon(icon.id, { mark: { ...icon.mark, style: { ...style, ...patch } } });
  };

  return (
    <div ref={bar} className={target?"edge-toolbar near-selection":"edge-toolbar"} role="group" aria-label={line ? '自由线样式' : '标注样式'}>
      {colors.map(([name, color]) => (
        <button key={color} title={name} aria-label={name} aria-pressed={color === style.color}
          className="edge-color" onClick={() => setStyle({ color })}>
          <span style={{ backgroundColor: color }} />
        </button>
      ))}
      <span className="dock-divider" />
      {widths.map(([name, width]) => (
        <button key={width} title={name} aria-label={name} aria-pressed={width === style.width}
          onClick={() => setStyle({ width })}>
          <svg width="21" height="18" aria-hidden="true">
            <path d="M2 9 H19" stroke="currentColor" strokeWidth={width} strokeLinecap="round" />
          </svg>
        </button>
      ))}
      <span className="dock-divider" />
      <button title={style.dashed ? '改为实线' : '改为虚线'} aria-label="虚线"
        aria-pressed={!!style.dashed} onClick={() => setStyle({ dashed: !style.dashed })}>
        <svg width="23" height="18" aria-hidden="true">
          <path d="M1 9 H22" stroke="currentColor" strokeWidth="2" strokeDasharray="5 3" />
        </svg>
      </button>
      {line && <>
        <span className="dock-divider" />
        <CapPicker start value={line.startCap ?? 'none'} change={startCap=>setStyle({startCap})}/>
        <CapPicker start={false} value={line.endCap ?? (edge?.directed ? 'arrow' : 'none')} change={endCap=>setStyle({endCap})}/>
      </>}
      {icon?.mark && <button aria-label="删除标注" title="删除标注"
        onClick={() => useCanvasStore.getState().removeIcon(icon.id)}>✕</button>}
    </div>
  );
}

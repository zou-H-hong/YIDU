import { useRef, useState } from 'react';
import { useEscape } from '../canvas/escape';

export function ImageViewer({ src, close }: {src:string; close:()=>void}) {
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({x:0,y:0});
  const drag = useRef<{x:number;y:number}|null>(null);
  useEscape(true, 80, close, 'reader');
  const zoom = (value:number) => {
    const next = Math.max(1,Math.min(8, value));
    setScale(next);
    if (next === 1) setOffset({x:0,y:0});
  };
  return <div className="reader-zoom" role="dialog" aria-label="查看大图" onClick={e=>{if(e.target===e.currentTarget)close()}}
    onWheel={e=>{e.stopPropagation();zoom(scale*Math.exp(-e.deltaY*.002))}}>
    <img src={src} alt="文档插图" draggable={false}
      style={{transform:`translate(${offset.x}px,${offset.y}px) scale(${scale})`}}
      onDoubleClick={()=>zoom(scale===1?2:1)}
      onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);drag.current={x:e.clientX-offset.x,y:e.clientY-offset.y}}}
      onPointerMove={e=>{if(drag.current)setOffset({x:e.clientX-drag.current.x,y:e.clientY-drag.current.y})}}
      onLostPointerCapture={()=>{drag.current=null}} />
    <div>
      <button onClick={()=>zoom(scale/1.4)}>−</button>
      <button onClick={()=>zoom(1)}>{Math.round(scale*100)}%</button>
      <button onClick={()=>zoom(scale*1.4)}>＋</button>
      <button autoFocus onClick={close} title="关闭大图">✕</button>
    </div>
  </div>;
}

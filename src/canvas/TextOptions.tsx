import {useEffect,useLayoutEffect,useRef} from 'react';
import {DockIcon} from './DockIcon';
import {useEscape} from './escape';
import type {Vec2} from '../store/types';

export type TextTool='free'|'text';
type Options={choose:(kind:TextTool)=>void};
export function TextOptions({choose}:Options){
  return <>
    <button onClick={()=>choose('free')} aria-keyshortcuts="T"><DockIcon name="free"/>文字 <kbd>T</kbd></button>
    <button onClick={()=>choose('text')} aria-keyshortcuts="B"><DockIcon name="text"/>文字框 <kbd>B</kbd></button>
  </>;
}

type DrawingTool='curve'|'straight'|'ellipse'|'rect';
type QuickAction=DrawingTool|'diagram';
export function DrawingOptions({choose}:{choose:(tool:DrawingTool)=>void}){
  return <>
    <button data-line-tool="curve" aria-keyshortcuts="L" onClick={()=>choose('curve')} title="按住 Shift 拖动画 S 弯"><DockIcon name="line"/>曲线 <kbd>L</kbd></button>
    <button data-line-tool="straight" onClick={()=>choose('straight')} title="按住 Shift 锁定 45° 方向"><DockIcon name="straight"/>直线</button>
    <button data-mark-tool="ellipse" aria-keyshortcuts="O" onClick={()=>choose('ellipse')}><DockIcon name="ellipse"/>圆圈 <kbd>O</kbd></button>
    <button data-mark-tool="rect" aria-keyshortcuts="R" onClick={()=>choose('rect')}><DockIcon name="rect"/>方框 <kbd>R</kbd></button>
  </>;
}

// 菜单按屏幕像素定位，建块位置单独保留为双击时的世界坐标。
export function QuickCanvasMenu({point,choose,close,draw}:Options&{point:Vec2;close:()=>void;draw:(action:QuickAction)=>void}){
  const ref=useRef<HTMLDivElement>(null);
  useEscape(true,75,close);
  useLayoutEffect(()=>{
    const box=ref.current!;
    const bounds=document.querySelector('.dock-zone')!.getBoundingClientRect();
    box.style.width=Math.min(184,bounds.width-12)+'px';
    const x=point.x+box.offsetWidth+16<bounds.right?point.x+8:point.x-box.offsetWidth-8;
    const y=point.y+box.offsetHeight+16<bounds.top?point.y+8:point.y-box.offsetHeight-8;
    box.style.left=Math.max(bounds.left+6,x)+'px';
    box.style.top=Math.max(6,Math.min(innerHeight-box.offsetHeight-6,y))+'px';
  },[point]);
  useEffect(()=>{
    const outside=(e:Event)=>{if(!ref.current?.contains(e.target as Node))close()};
    const key=(e:KeyboardEvent)=>{
      if(e.isComposing||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey)return;
      const k=e.key.toLowerCase();
      const items=Array.from(ref.current!.querySelectorAll('button'));
      const shortcut=items.find(b=>b.getAttribute('aria-keyshortcuts')?.toLowerCase()===k);
      if(shortcut){
        e.preventDefault();e.stopPropagation();shortcut.click();
      }else if(k==='arrowdown'||k==='arrowup'){
        e.preventDefault();e.stopPropagation();
        const idx=items.findIndex(b=>b===document.activeElement);
        const next=k==='arrowdown'?idx+1:(idx<0?0:idx)-1;
        items[(next+items.length)%items.length].focus();
      }else if(k!=='enter'&&k!=='escape'&&k!==' ')close();
    };
    window.addEventListener('pointerdown',outside,true);
    window.addEventListener('wheel',outside,true);
    window.addEventListener('resize',close);
    window.addEventListener('keydown',key,true);
    return ()=>{
      window.removeEventListener('pointerdown',outside,true);
      window.removeEventListener('wheel',outside,true);
      window.removeEventListener('resize',close);
      window.removeEventListener('keydown',key,true);
    };
  },[close]);
  return <div ref={ref} className="dock-pop tool-menu quick-text" role="group" aria-label="画布快捷菜单">
    <TextOptions choose={choose}/>
    <DrawingOptions choose={draw}/>
    <button data-action="diagram" onClick={()=>draw('diagram')} title="用 AI 图解选中内容"><DockIcon name="diagram"/>图解 <kbd>AI</kbd></button>
  </div>;
}

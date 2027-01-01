import {useLayoutEffect,useRef} from 'react';
import {create} from 'zustand';

const key='text-canvas.reader-right';
function initial(){
  try{return localStorage.getItem(key)==='1'}catch{return false}
}
export const usePanelLayout=create<{right:boolean;swap:()=>void}>(set=>({
  right:initial(),
  swap:()=>set(state=>{
    try{localStorage.setItem(key,state.right?'0':'1')}catch{/* 会话中仍可切换 */}
    return {right:!state.right};
  }),
}));

// 以面板实际占宽计算可用画布，兼容窄窗口下的 CSS 限宽。
export function usePanelWidth<T extends HTMLElement>(name:'--reader-w'|'--ai-side-w',open:boolean,onWidth?:(width:number)=>void){
  const root=useRef<T>(null);
  useLayoutEffect(()=>{
    const html=document.documentElement;
    const el=root.current;
    if(!open||!el){html.style.setProperty(name,'0px');return}
    const update=()=>{
      const width=el.offsetWidth;
      html.style.setProperty(name,width+'px');
      onWidth?.(width);
    };
    const observer=new ResizeObserver(update);
    observer.observe(el);
    update();
    return ()=>{observer.disconnect();html.style.setProperty(name,'0px')};
  },[name,open,onWidth]);
  return root;
}

import {memo,useEffect,useRef,useState} from 'react';
import {useCanvasStore} from '../store/canvasStore';
import {fromBlock} from './branch';
import {pickKey,replaceShelf,type Picked} from './holding';
import {blockViews,renderView} from './blockViews';

function excerptPage(text:string){
  const c=document.createElement('canvas');
  c.width=460;c.height=246;
  const ctx=c.getContext('2d')!;
  ctx.fillStyle='#fffaf0';ctx.fillRect(0,0,c.width,c.height);
  ctx.font='24px serif';ctx.fillStyle='#463e2f';
  let line='',y=43;
  for(const ch of text){
    if(ch==='\n'||ctx.measureText(line+ch).width>410){
      ctx.fillText(line,24,y);line='';y+=36;
      if(y>228)break;
    }
    if(ch!=='\n')line+=ch;
  }
  if(line&&y<=228)ctx.fillText(line,24,y);
  return c;
}

function copyCanvas(to:HTMLCanvasElement,from:HTMLCanvasElement){
  to.width=from.width;to.height=from.height;
  to.getContext('2d')!.drawImage(from,0,0);
}

type Props={items:Picked[];busy:boolean;attached:boolean;attach:()=>void;associate:()=>void};
export const HeldShelf=memo(function HeldShelf({items,busy,attached,attach,associate}:Props){
  const blocks=useCanvasStore(s=>s.blocks);
  const icons=useCanvasStore(s=>s.icons);
  const edges=useCanvasStore(s=>s.edges);
  const layers=useCanvasStore(s=>s.layers);
  const grid=useRef<HTMLDivElement>(null);
  const zoom=useRef<HTMLCanvasElement>(null);
  const [hover,highlight]=useState<number>();
  const [collapsed,fold]=useState(false);
  useEffect(()=>{fold(false);highlight(undefined)},[items]);
  useEffect(()=>{
    const root=grid.current;
    if(!root||collapsed)return;
    // 一次只绘制一个可见缩略图。滚动离开视口、关闭侧栏或修改画布时取消剩余任务。
    let stopped=false,task=0,running=false;
    let views:ReturnType<typeof blockViews>|undefined;
    const queue=new Set<HTMLCanvasElement>();
    function next(){
      if(running||stopped||!queue.size)return;
      running=true;
      task=requestAnimationFrame(async()=>{
        const canvas=queue.values().next().value;
        if(canvas){
          queue.delete(canvas);
          const n=Number(canvas.dataset.index),p=items[n],block=blocks.find(b=>b.id===p.id);
          try{
            let image:HTMLCanvasElement|undefined;
            if(block&&p.excerpt)image=excerptPage(p.excerpt.text);
            else if(block){
              views??=blockViews();
              const view=views.frame(fromBlock(block),n+1);
              if(view)image=await renderView(view,480);
            }
            if(!stopped){
              copyCanvas(canvas,image??excerptPage('来源不可见'));
              canvas.dataset.ready='true';
              if(canvas.closest(':hover.held-item,:focus-within.held-item')&&zoom.current)copyCanvas(zoom.current,canvas);
            }
          }catch{
            if(!stopped)copyCanvas(canvas,excerptPage('预览不可用'));
          }
        }
        running=false;next();
      });
    }
    const observer=new IntersectionObserver(entries=>{
      for(const entry of entries){
        const canvas=entry.target as HTMLCanvasElement;
        if(entry.isIntersecting){
          if(canvas.dataset.ready!=='true')queue.add(canvas);
        }else queue.delete(canvas);
      }
      next();
    },{root});
    // 首次打开立即绘制，连续拖动和编辑期间等待内容稳定再刷新。
    const start=()=>root.querySelectorAll('canvas').forEach(c=>{delete c.dataset.ready;observer.observe(c)});
    const timer=root.querySelector('canvas[data-ready]')?window.setTimeout(start,110):undefined;
    if(timer===undefined)start();
    return ()=>{stopped=true;clearTimeout(timer);cancelAnimationFrame(task);observer.disconnect()};
  },[items,blocks,icons,edges,layers,collapsed]);
  useEffect(()=>{
    if(hover===undefined||!grid.current||!zoom.current)return;
    const c=grid.current.querySelector<HTMLCanvasElement>('canvas[data-index="'+hover+'"]');
    if(c)copyCanvas(zoom.current,c);
  },[hover]);
  return <section className="held-list" aria-label="暂存书签">
    <header>
      <button className="held-count" aria-expanded={!collapsed} onClick={()=>fold(!collapsed)}>
        <svg width="13" height="16" viewBox="0 0 14 18" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
          <path d="M2 2h10v14l-5-4-5 4Z" strokeLinejoin="round"/></svg>
        暂存 {items.length}<span>{collapsed?'▸':'▾'}</span></button>
      <button className="held-clear" disabled={busy} onClick={()=>replaceShelf([])}>清空</button>
      <button className="held-cite" aria-pressed={attached} disabled={busy}
        title="在下方输入问题，用暂存内容提问" onClick={attach}>{attached?'已引用':'引用'}</button>
      <button data-held-send disabled={busy} title="只用暂存内容联想" onClick={associate}>联想</button>
    </header>
    {!collapsed&&<div className="held-items" ref={grid} onScroll={()=>highlight(undefined)}>
      {items.map((p,n)=><div className="held-item" key={pickKey(p)} tabIndex={0} aria-label={'暂存第 '+(n+1)+' 项'}
        onMouseEnter={()=>highlight(n)} onMouseLeave={()=>highlight(undefined)}
        onFocus={()=>highlight(n)} onBlur={()=>highlight(undefined)}>
        <canvas data-index={n}/>
        <button aria-label={'移除暂存第 '+(n+1)+' 项'} disabled={busy} onClick={()=>{
          replaceShelf(items.filter(item=>item!==p));
        }}>×</button>
      </div>)}
    </div>}
    {!collapsed&&hover!==undefined&&<div className="held-preview"><canvas ref={zoom}/></div>}
  </section>;
});

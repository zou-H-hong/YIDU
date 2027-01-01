import {useContext,useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {useEscape} from '../canvas/escape';
import {cardPaint,hex,PaperMode,rgba,tints} from './cardPaint';
import {useCanvasStore} from '../store/canvasStore';

type HSV={h:number;s:number;v:number};
function hsv(color:string):HSV{
  const [r,g,b]=rgba(color);
  const high=Math.max(r,g,b),low=Math.min(r,g,b),delta=high-low;
  const sector=!delta?0:high===r?(g-b)/delta:high===g?2+(b-r)/delta:4+(r-g)/delta;
  return {h:(sector*60+360)%360,s:high?delta/high:0,v:high/255};
}
function toHex({h,s,v}:HSV){
  const channel=(n:number)=>{
    const k=(n+h/60)%6;
    return hex(255*v*(1-s*Math.max(0,Math.min(k,4-k,1))));
  };
  return '#'+channel(5)+channel(3)+channel(1);
}
type Props={
  fill?:string;ai?:boolean;
  preview:(color?:string)=>void;
  apply:(color?:string)=>void;
};
export function CardFill({fill,ai,preview,apply}:Props){
  const mode=useContext(PaperMode);
  const trigger=useRef<HTMLButtonElement>(null);
  const panel=useRef<HTMLDivElement>(null);
  const [open,show]=useState(false);
  const [custom,edit]=useState(false);
  const [color,setColor]=useState(()=>hsv('#76adb3'));
  const [opacity,setOpacity]=useState(40);
  const [input,type]=useState('');
  const current=cardPaint(mode,fill,ai);
  const value=toHex(color);
  const draft=value+hex(opacity*255/100);
  const viewport=useCanvasStore(s=>open?s.viewport:null);
  function close(){show(false);edit(false);preview()}
  function choose(next?:string){apply(next);close()}
  function begin(){
    const base=fill&&/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(fill)?fill:'#76adb366';
    setColor(hsv(base));type(base.slice(0,7));
    setOpacity(Math.round(rgba(base)[3]*100/255));
    edit(true);
  }
  useEscape(open,90,()=>{if(custom){edit(false);preview()}else close()});
  useLayoutEffect(()=>{
    if(!open)return;
    const outside=(e:PointerEvent)=>{
      if(!trigger.current?.contains(e.target as Node)&&!panel.current?.contains(e.target as Node)){
        show(false);edit(false);
      }
    };
    document.addEventListener('pointerdown',outside,true);
    return ()=>{document.removeEventListener('pointerdown',outside,true);preview()};
  },[open,preview]);
  useLayoutEffect(()=>{if(open&&custom)preview(draft)},[open,custom,draft,preview]);
  useLayoutEffect(()=>{
    if(!open)return;
    const position=()=>{
      const menu=panel.current,rect=trigger.current?.getBoundingClientRect();
      if(!menu||!rect)return;
      const h=menu.offsetHeight,w=menu.offsetWidth;
      const block=trigger.current?.closest('[data-block-id]')?.getBoundingClientRect();
      let left=8,right=innerWidth-8;
      for(const side of document.querySelectorAll('.reader-panel,.ai-sidebar')){
        const bounds=side.getBoundingClientRect();
        if(bounds.right<=rect.left)left=Math.max(left,bounds.right+8);
        if(bounds.left>=rect.right)right=Math.min(right,bounds.left-8);
      }
      if(right-left<w){left=8;right=innerWidth-8}
      // 放在文字块侧面，留出预览空间。窄屏优先放在工具栏上方。
      let x=rect.left-8,y=rect.bottom+10;
      if(block&&block.right+w+14<=right)x=block.right+14;
      else if(block&&block.left-w-14>=left)x=block.left-w-14;
      else if(rect.top>h+16)y=rect.top-h-10;
      else if(block&&block.bottom+h+18<=innerHeight)y=block.bottom+10;
      menu.style.left=Math.max(left,Math.min(right-w,x))+'px';
      menu.style.top=Math.max(8,Math.min(innerHeight-h-8,y))+'px';
    };
    position();
    window.addEventListener('resize',position);
    return ()=>window.removeEventListener('resize',position);
  },[open,custom,viewport]);

  function adjust(patch:Partial<HSV>){
    const next={...color,...patch};
    setColor(next);type(toHex(next));
  }
  function sample(e:React.PointerEvent<HTMLDivElement>){
    const rect=e.currentTarget.getBoundingClientRect();
    const clamp=(n:number)=>Math.max(0,Math.min(1,n));
    adjust({s:clamp((e.clientX-rect.left)/rect.width),v:1-clamp((e.clientY-rect.top)/rect.height)});
  }
  return <>
    <button ref={trigger} className={'tool-btn'+(open?' is-active':'')} title="底色" aria-expanded={open}
      onClick={()=>open?close():show(true)}>
      <span className={'fill-preview'+(fill==='transparent'?' is-transparent':'')}
        style={{backgroundColor:fill==='transparent'?undefined:current.solid,borderColor:current.stroke}}/>底色
    </button>
    {open&&createPortal(<div className="card-palette" ref={panel} role="dialog" aria-label="文字块底色"
      onPointerDown={e=>e.stopPropagation()} onMouseDown={e=>e.stopPropagation()}
      onClick={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()} onWheel={e=>e.stopPropagation()}
      onKeyDown={e=>e.stopPropagation()}>
      {!custom?<><div className="paint-actions">
        <button aria-pressed={!fill} onClick={()=>choose()}>随主题</button>
        <button aria-pressed={fill==='transparent'} onClick={()=>choose('transparent')}>透明</button>
        <button onClick={begin} className="custom-paint">自定义</button>
      </div>
      <div className="paint-grid">{tints.map(([name,tint])=>{
        const paint=cardPaint(mode,tint);
        return <button key={name} aria-pressed={fill===tint} title={name} onClick={()=>choose(tint)}>
          <i style={{background:paint.solid,borderColor:paint.stroke}}/>{name}
        </button>;
      })}</div></>:<>
        <div className="paint-actions">
          <button onClick={()=>{edit(false);preview()}}>‹ 返回</button>
          <strong>自定义底色</strong>
          <button onClick={close}>取消</button>
        </div>
        <div className="paint-plane" aria-label="饱和度和明度" style={{backgroundColor:'hsl('+color.h+' 100% 50%)'}}
          onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);sample(e)}}
          onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))sample(e)}}>
          <span style={{left:color.s*100+'%',top:(1-color.v)*100+'%',background:value}}/>
        </div>
        <input aria-label="色相" type="range" className="paint-hue" value={color.h} min={0} max={360} onChange={e=>adjust({h:+e.target.value})}/>
        <label className="paint-alpha">不透明度
          <input type="range" min={0} max={100} value={opacity} onChange={e=>setOpacity(+e.target.value)}/>
          <output>{opacity}%</output>
        </label>
        <div className="paint-actions">
          <i style={{background:cardPaint(mode,draft).solid}}/>
          <input aria-label="十六进制颜色" className="paint-hex" maxLength={7} value={input} spellCheck={false}
            onChange={e=>{
              const next=e.target.value;type(next);
              if(/^#?[0-9a-f]{6}$/i.test(next))setColor(hsv('#'+next.slice(-6)));
            }}/>
          <button className="apply-paint" disabled={!/^#?[0-9a-f]{6}$/i.test(input)}
            onClick={()=>choose(draft)}>应用</button>
        </div>
      </>}
    </div>,document.body)}
  </>;
}

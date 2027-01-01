import { useEscape } from './escape';
import { useRef, useState } from 'react';
import type { LogicIcon, Vec2 } from '../store/types';
import { useCanvasStore } from '../store/canvasStore';
import {GuideGraphic} from './GuideGraphic';
import { glyphOf,signOf } from './logicIconDefs';

/** 自由逻辑图标（手绘风小芯片）：可拖动、可选中、Delete 删除 */
export function LogicIconChip({ icon, scale }: { icon: LogicIcon; scale: number }) {
  const setSelection = useCanvasStore((s) => s.setSelection);
  const updateIcon = useCanvasStore((s) => s.updateIcon);
  const selected = useCanvasStore(
    (s) => s.selection.type === 'icon' ? s.selection.iconId === icon.id :
      s.selection.type === 'block' && s.selection.iconIds?.includes(icon.id),
  );
  const dragRef = useRef<{ start: Vec2; pos: Vec2; moved: boolean; resizing?:string; width:number; height:number } | null>(null);

  const [draft,setDraft]=useState<string|null>(null);
  const bookmark=icon.bookmark;
  const cancelled=useRef(false);
  useEscape(draft!==null,80,()=>{cancelled.current=true;setDraft(null)});
  const edit=()=>{
    if(!bookmark)return;
    cancelled.current=false;
    setDraft(bookmark.label);
  };
  const limited=(value:string)=>Array.from(value).slice(0,6).join('');
  const commit=()=>{
    if(!bookmark||draft===null||cancelled.current)return;
    const label=limited(draft.trim());
    if(label && label!==bookmark.label) updateIcon(icon.id,{bookmark:{...bookmark,label}});
    setDraft(null);
  };
  if (icon.attach.type !== 'free') return null; // 附着到线上的图标后续渲染

  const pos = icon.attach.pos;
  const size=icon.symbolSize??34;
  const sign=signOf(icon.sign);
  const height=icon.symbolHeight??size;
  const handles=['se','nw','ne','sw'];
  if(size*scale>=24)handles.push('n','s');
  if(height*scale>=24)handles.push('e','w');

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    setSelection({ type: 'icon', iconId: icon.id });
    dragRef.current = { start: { x: e.clientX, y: e.clientY }, pos: { ...pos }, moved: false, width:size,height,resizing:(e.target as HTMLElement).dataset.resize };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const rawDx = e.clientX - d.start.x;
    const rawDy = e.clientY - d.start.y;
    if (!d.moved && Math.hypot(rawDx, rawDy) < 3) return;
    d.moved = true;
    if(d.resizing){
      if(!sign){
        updateIcon(icon.id,{symbolSize:Math.max(20,Math.min(380,d.width+(rawDx+rawDy)/(2*scale)))});
        return;
      }
      const west=d.resizing.includes('w'),north=d.resizing.includes('n');
      const limit=(n:number)=>Math.max(28,Math.min(4096,n));
      const w=/[ew]/.test(d.resizing)?limit(d.width+(west?-rawDx:rawDx)/scale):d.width;
      const h=/[ns]/.test(d.resizing)?limit(d.height+(north?-rawDy:rawDy)/scale):d.height;
      const x=d.pos.x+(west?d.width-w:0),y=d.pos.y+(north?d.height-h:0);
      updateIcon(icon.id,{symbolSize:w,symbolHeight:h,attach:{type:'free',pos:{x,y}}});
      return;
    }
    updateIcon(icon.id, {
      attach: { type: 'free', pos: { x: d.pos.x + rawDx / scale, y: d.pos.y + rawDy / scale } },
    });
  };

  const onPointerUp = () => {
    dragRef.current = null;
  };

  return (
    <div
      data-icon-id={icon.id}
      data-guide={sign?.id}
      data-bookmark={bookmark?.label}
      className={`${bookmark?'canvas-bookmark':'logic-icon'}${selected ? ' is-selected' : ''}`}
      style={{ left: pos.x, top: pos.y, ...(!bookmark && {width:size,height,fontSize:sign?undefined:size*.8}) }}
      title={bookmark ? bookmark.label+' · 双击改名' : sign ? sign.label : icon.customGlyph ? '自定义符号' : undefined}
      onDoubleClick={e=>{e.stopPropagation();edit()}}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      {bookmark ? <>
        <span className="bookmark-circle">{Array.from(bookmark.label)[0]}</span>
        {Array.from(bookmark.label).length>1 && <span className="bookmark-label">{Array.from(bookmark.label).slice(1).join('')}</span>}
        {draft!==null && <input autoFocus aria-label="标记名称" className="bookmark-name"
          style={{transform:`scale(${1/scale})`}} value={draft} placeholder="最多 6 个字"
          onFocus={e=>e.target.select()} onPointerDown={e=>e.stopPropagation()}
          onDoubleClick={e=>e.stopPropagation()}
          onCompositionEnd={e=>setDraft(limited(e.currentTarget.value))}
          onChange={e=>setDraft((e.nativeEvent as InputEvent).isComposing ? e.target.value : limited(e.target.value))}
          onKeyDown={e=>{
            e.stopPropagation();
            if(e.key==='Enter'&&!e.nativeEvent.isComposing)e.currentTarget.blur();
          }}
          onBlur={commit}/>}
      </>:<>
        {sign?<GuideGraphic sign={sign} width={size} height={height} rotation={icon.rotation}/>:glyphOf(icon)}
        {selected&&sign&&<button className="sign-rotate" title="顺时针旋转 90°" aria-label="旋转符号"
          style={{transform:`scale(${1/scale}) translateY(-7px)`}} onPointerDown={e=>e.stopPropagation()}
          onClick={e=>{e.stopPropagation();updateIcon(icon.id,{
            rotation:((icon.rotation??0)+90)%360,symbolSize:height,symbolHeight:size,
            attach:{type:'free',pos:{x:pos.x+(size-height)/2,y:pos.y+(height-size)/2}},
          })}}>
          <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M16 8a6.5 6.5 0 1 0 .1 4M16 3v5h-5"/>
          </svg>
        </button>}
        {selected&&sign&&handles.map(dir=><span key={dir} className="symbol-resize" data-resize={dir} title="拖动拉伸"
          style={{left:dir.includes('w')?'0%':dir.includes('e')?'100%':'50%',
            top:dir.includes('n')?'0%':dir.includes('s')?'100%':'50%',
            cursor:dir+'-resize',transform:`translate(-50%, -50%) scale(${1/scale})`}}/>)}
        {selected&&!sign&&<span className="symbol-resize" data-resize="se" title="拖动缩放" style={{transform:`scale(${1/scale})`}}/>}</>}
    </div>
  );
}

import { useRef } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import type { Bounds, LogicIcon, MarkShape, ShapeMark, Vec2 } from '../store/types';
import { useEscape } from './escape';

export function markBounds(start: Vec2, end: Vec2, equal: boolean, min: number): Bounds {
  const dx = end.x - start.x, dy = end.y - start.y;
  const w = Math.max(min, Math.abs(dx), equal ? Math.abs(dy) : 0);
  const h = equal ? w : Math.max(min, Math.abs(dy));
  return { x: dx < 0 ? start.x - w : start.x, y: dy < 0 ? start.y - h : start.y, w, h };
}

export const markInk = { color: '#b56440', width: 1.5 };

function outline(shape: MarkShape, w: number, h: number) {
  return shape === 'ellipse'
    ? <path strokeLinecap="round" d={`M${.71*w} ${.045*h} C${.41*w} ${-.095*h} 0 ${.12*h} 0 ${.55*h} S${.43*w} ${1.07*h} ${.72*w} ${.925*h} S${1.1*w} ${.33*h} ${.86*w} ${.115*h} Q${.75*w} ${.014*h} ${.53*w} ${.066*h}`}/>
    : <path strokeLinejoin="round" d={`M1 1 Q${w*.52} -1 ${w} 1 Q${w-1} ${h*.54} ${w} ${h} Q${w*.45} ${h-2} 0 ${h} Q2 ${h*.54} 1 1 Z`}/>;
}

export function MarkPreview({ box, shape }: { box: Bounds; shape: MarkShape }) {
  const { x, y, w, h } = box;
  return <svg className="canvas-mark mark-preview" style={{ left: x, top: y }} width={w} height={h}
    fill="none" stroke={markInk.color} strokeWidth={markInk.width}>{outline(shape, w, h)}</svg>;
}

type Corner = 'nw' | 'ne' | 'sw' | 'se';
interface Gesture { start: Vec2; pos: Vec2; original: ShapeMark; corner?: Corner }

export function CanvasMark({ icon, scale }: { icon: LogicIcon; scale: number }) {
  const selected = useCanvasStore(s => s.selection.type === 'icon' ? s.selection.iconId === icon.id
    : s.selection.type === 'block' && s.selection.iconIds?.includes(icon.id));
  const update = useCanvasStore(s => s.updateIcon);
  const drag = useRef<Gesture | null>(null);
  const cancel = () => {
    const d = drag.current;
    if (!d) return false;
    drag.current = null;
    update(icon.id, { attach: { type: 'free', pos: d.pos }, mark: d.original });
  };
  useEscape(!!selected, 35, cancel);
  if (!icon.mark || icon.attach.type !== 'free') return null;
  const { w, h, shape, style } = icon.mark;
  const pos = icon.attach.pos;
  const start = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 || e.currentTarget.closest('.is-space-down,.is-placing,.is-connecting')) return;
    e.stopPropagation();
    e.preventDefault();
    useCanvasStore.getState().setSelection({ type: 'icon', iconId: icon.id });
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { start: { x: e.clientX, y: e.clientY }, pos, original: icon.mark!,
      corner: (e.target as SVGElement).dataset.corner as Corner | undefined };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.start.x) / scale, dy = (e.clientY - d.start.y) / scale;
    if (!d.corner) {
      update(icon.id, { attach: { type: 'free', pos: { x: d.pos.x + dx, y: d.pos.y + dy } } });
      return;
    }
    const west = d.corner.includes('w'), north = d.corner.includes('n');
    const fixed = { x: d.pos.x + (west ? d.original.w : 0), y: d.pos.y + (north ? d.original.h : 0) };
    const end = { x: d.pos.x + (west ? 0 : d.original.w) + dx, y: d.pos.y + (north ? 0 : d.original.h) + dy };
    const box = markBounds(fixed, end, e.shiftKey, 8 / scale);
    update(icon.id, { attach: { type: 'free', pos: { x: box.x, y: box.y } },
      mark: { ...d.original, w: box.w, h: box.h } });
  };

  return <svg className="canvas-mark" data-icon-id={icon.id} data-mark={shape}
    style={{ left: pos.x, top: pos.y }} width={w} height={h} fill="none"
    onPointerDown={start} onPointerMove={move} onPointerCancel={cancel}
    onLostPointerCapture={() => { drag.current = null; }} onPointerUp={() => { drag.current = null; }}>
    <g stroke={style.color} strokeWidth={style.width} strokeDasharray={style.dashed ? '8 6' : undefined}>
      {outline(shape, w, h)}
    </g>
    <g className="mark-hit" stroke="transparent" strokeWidth={Math.max(style.width, 10 / scale)}
      pointerEvents="stroke" cursor="move">{outline(shape, w, h)}</g>
    {selected && <>
      {shape === 'ellipse' && <rect width={w} height={h} stroke="var(--selected)" opacity=".55"
        strokeWidth={1 / scale} strokeDasharray={4 / scale} />}
      {(['nw','ne','sw','se'] as const).map(corner => (
        <circle key={corner} data-corner={corner} cx={corner.includes('w') ? 0 : w} cy={corner.includes('n') ? 0 : h}
          fill="white" stroke="var(--selected)" strokeWidth={1.5 / scale} r={4.5 / scale} pointerEvents="all"
          cursor={corner === 'nw' || corner === 'se' ? 'nwse-resize' : 'nesw-resize'} />
      ))}
    </>}
  </svg>;
}

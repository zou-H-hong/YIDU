import { useRef } from 'react';
import type { Bounds, CanvasGroup } from '../store/types';
import { useCanvasStore } from '../store/canvasStore';
import { useConnectStore } from '../edges/connectStore';
import { memberCount } from '../store/groups';
import { boundsOf, groupSelection } from './groupBounds';
import { BlockPorts } from '../blocks/BlockPorts';
import { useEscape } from './escape';

type Side = 'top' | 'right' | 'bottom' | 'left';
interface Drag {
  original: Bounds;
  minimum: Bounds;
  x: number;
  y: number;
  side?: Side;
}

export function GroupFrame({ group, zoom }: { group: CanvasGroup; zoom: number }) {
  const selected = useCanvasStore(s => s.selection.type === 'group' && s.selection.groupId === group.id);
  const drag = useRef<Drag | null>(null);
  const cancel = () => {
    const d = drag.current;
    if (!d) return false;
    drag.current = null;
    const st = useCanvasStore.getState();
    if (d.side) st.resizeGroup(group.id, d.original);
    else st.moveGroup(group.id, { x: d.original.x, y: d.original.y });
  };
  useEscape(selected, 35, cancel);
  const down = (e: React.PointerEvent) => {
    if (e.button !== 0 || e.currentTarget.closest('.is-space-down,.is-placing,.is-connecting')) return;
    e.preventDefault();
    e.stopPropagation();
    const side = (e.target as HTMLElement).dataset.groupSide as Side | undefined;
    const { x, y, w, h } = group;
    const original = { x, y, w, h };
    drag.current = { original, minimum: side ? boundsOf(group, 26) ?? original : original,
      x: e.clientX, y: e.clientY, side };
    e.currentTarget.setPointerCapture(e.pointerId);
    useCanvasStore.getState().setSelection({ type: 'group', groupId: group.id });
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.x) / zoom, dy = (e.clientY - d.y) / zoom;
    const { original: r, minimum: m, side } = d;
    const st = useCanvasStore.getState();
    if (!side) {
      st.moveGroup(group.id, { x: r.x + dx, y: r.y + dy });
      return;
    }
    const left = side === 'left' ? Math.min(r.x + dx, m.x, r.x + r.w - 60) : r.x;
    const top = side === 'top' ? Math.min(r.y + dy, m.y, r.y + r.h - 60) : r.y;
    const right = side === 'right' ? Math.max(r.x + r.w + dx, m.x + m.w, r.x + 60) : r.x + r.w;
    const bottom = side === 'bottom' ? Math.max(r.y + r.h + dy, m.y + m.h, r.y + 60) : r.y + r.h;
    st.resizeGroup(group.id, { x: left, y: top, w: right - left, h: bottom - top });
  };
  return (
    <div className={`group-frame${selected ? ' is-selected' : ''}`} data-group-id={group.id}
      style={{ left: group.x, top: group.y, width: group.w, height: group.h }}
      onPointerDown={down} onPointerMove={move}
      onPointerUp={() => { drag.current = null; }} onPointerCancel={cancel}
      onLostPointerCapture={() => { drag.current = null; }}>
      {(group.name||group.reading)&&<span className="group-reading-title">{group.name||group.reading?.title}</span>}
      <BlockPorts blockId={group.id} />
      {selected && (['top','right','bottom','left'] as const).map(side => (
        <span key={side} data-group-side={side} title="拖动调整群组边界"
          style={{ transform: `translate(-50%,-50%) scale(${Math.min(1 / zoom, .6 * (side === 'left' || side === 'right' ? group.h : group.w) / 44)})` }} />
      ))}
    </div>
  );
}

export function GroupAction() {
  const selection = useCanvasStore(s => s.selection);
  const connecting = useConnectStore(s => s.mode !== 'none');
  const grouped = selection.type === 'group';
  if (connecting || (!grouped && (selection.type !== 'block' || memberCount(selection) < 2))) return null;
  return (
    <button className="group-action" data-group-action={grouped ? 'ungroup' : 'group'}
      onPointerDown={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}
      onClick={() => grouped ? useCanvasStore.getState().ungroup(selection.groupId) : groupSelection()}>
      {grouped ? '取消群组' : '群组'}<kbd>{grouped ? 'Ctrl+Shift+G' : 'Ctrl+G'}</kbd>
    </button>
  );
}

import type { Bounds, GroupMembers, Selection, Viewport } from '../store/types';
import { useCanvasStore } from '../store/canvasStore';
import { encompass, internalLine, memberCount } from '../store/groups';
import { screenToWorld } from './coords';

export function members(selection: Extract<Selection, { type: 'block' }>): GroupMembers {
  return { blockIds: selection.blockIds, iconIds: selection.iconIds ?? [], edgeIds: selection.edgeIds ?? [] };
}

function worldBox(el: Element, vp: Viewport): Bounds {
  const r = el.getBoundingClientRect();
  return { ...screenToWorld(r, vp), w: r.width / vp.zoom, h: r.height / vp.zoom };
}

// 仅量实际内容，不把工具条、端口、加点手柄等临时控件算进边界。
export function measureMembers(includeAiEdges = false) {
  const vp = useCanvasStore.getState().viewport;
  const boxes = new Map<string, Bounds>();
  document.querySelectorAll<HTMLElement>('[data-block-id], [data-icon-id]').forEach(el => {
    boxes.set(el.dataset.blockId ?? el.dataset.iconId!, worldBox(el, vp));
  });
  document.querySelectorAll<SVGGElement>('[data-edge-id]').forEach(el => {
    const parts = Array.from(el.querySelectorAll('[data-edge-kind], .edge-label, .edge-start, .edge-arrow'));
    if (includeAiEdges || el.querySelector('[data-edge-kind="annot"]')) {
      boxes.set(el.dataset.edgeId!, encompass(parts.map(p => worldBox(p, vp)), 1));
    }
  });
  return boxes;
}

export function boundsOf(items: GroupMembers, padding: number) {
  const boxes = measureMembers();
  const all = [...items.blockIds, ...items.iconIds, ...items.edgeIds].flatMap(id => boxes.get(id) ?? []);
  return all.length ? encompass(all, padding) : null;
}

export function marqueeSelection(area: Bounds): Selection {
  const st = useCanvasStore.getState();
  const boxes = measureMembers();
  const hit = (id: string, full = false) => {
    const r = boxes.get(id);
    if (!r) return false;
    if (full) return r.x >= area.x && r.y >= area.y &&
      r.x + r.w <= area.x + area.w && r.y + r.h <= area.y + area.h;
    return r.x < area.x + area.w && r.x + r.w > area.x && r.y < area.y + area.h && r.y + r.h > area.y;
  };
  const blockIds = st.blocks.filter(b => hit(b.id)).map(b => b.id);
  const iconIds = st.icons.filter(i => hit(i.id)).map(i => i.id);
  const ids = new Set(blockIds);
  const edgeIds = st.edges.filter(e => boxes.has(e.id) && internalLine(e, ids) &&
    (hit(e.id, true) || (e.from.target.type !== 'point' && e.to.target.type !== 'point'))).map(e => e.id);
  if (!blockIds.length && !iconIds.length && edgeIds.length === 1) return { type: 'edge', edgeId: edgeIds[0] };
  if (!blockIds.length && !edgeIds.length && iconIds.length === 1) return { type: 'icon', iconId: iconIds[0] };
  if (!blockIds.length && !iconIds.length && !edgeIds.length) return { type: 'none' };
  return { type: 'block', blockIds, iconIds, edgeIds, fromMarquee:true };
}

export function groupSelection() {
  const st = useCanvasStore.getState();
  const sel = st.selection;
  if (sel.type !== 'block' || memberCount(sel) < 2) return;
  const selected = members(sel);
  const ids = new Set(selected.blockIds);
  // Shift 加选的块之间也保留人工线的弯曲形状。
  for (const e of st.edges) {
    if (internalLine(e, ids) && e.from.target.type !== 'point' && e.to.target.type !== 'point' &&
        !selected.edgeIds.includes(e.id)) selected.edgeIds = [...selected.edgeIds, e.id];
  }
  const bounds = boundsOf(selected, 32);
  if (bounds) st.createGroup(selected, bounds);
}

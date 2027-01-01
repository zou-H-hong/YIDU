import type { Bounds, Vec2, Viewport } from '../store/types';

/** 世界坐标 → 屏幕坐标 */
export function worldToScreen(p: Vec2, vp: Viewport): Vec2 {
  return { x: p.x * vp.zoom + vp.x, y: p.y * vp.zoom + vp.y };
}

/** 屏幕坐标 → 世界坐标 */
export function screenToWorld(s: Vec2, vp: Viewport): Vec2 {
  return { x: (s.x - vp.x) / vp.zoom, y: (s.y - vp.y) / vp.zoom };
}

/** 以屏幕锚点为中心缩放，返回新 viewport */
export function zoomAt(vp: Viewport, screenPt: Vec2, newZoom: number): Viewport {
  // 全览允许缩得更远，随后放大时从当前倍率连续过渡。
  const z = Math.min(MAX_ZOOM, Math.max(Math.min(MIN_ZOOM, vp.zoom), newZoom));
  const world = screenToWorld(screenPt, vp);
  return {
    x: screenPt.x - world.x * z,
    y: screenPt.y - world.y * z,
    zoom: z,
  };
}

export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 4;

/** 给左右面板和上下工具条留出空间，所有导航操作共用同一可视区域。 */
export function availableArea(width: number, height: number, left: number, right: number, toolbarBottom = 56): Bounds {
  const y = Math.max(76, toolbarBottom + 20);
  return { x: left + 28, y, w: Math.max(1, width - left - right - 56), h: Math.max(1, height - y - 96) };
}

export const centerOf = (b: Bounds): Vec2 => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

export function focusAt(area: Bounds, world: Vec2, zoom: number): Viewport {
  const c = centerOf(area);
  return { x: c.x - world.x * zoom, y: c.y - world.y * zoom, zoom };
}

export function fitBox(area: Bounds, box: Bounds): Viewport {
  const zoom = Math.min(1, area.w / Math.max(1, box.w), area.h / Math.max(1, box.h));
  return focusAt(area, centerOf(box), zoom);
}

/** 屏幕坐标转换成文字容器自身的滚动量，不能用它平移画布。 */
export function caretScroll(frame: {top: number; bottom: number}, caret: {top: number; bottom: number}, zoom: number) {
  const pad = Math.min(6 * zoom, (frame.bottom - frame.top) / 8);
  if (caret.bottom > frame.bottom - pad) return (caret.bottom - frame.bottom + pad) / zoom;
  if (caret.top < frame.top + pad) return (caret.top - frame.top - pad) / zoom;
  return 0;
}

/** 已有内容可见或刚离开视野时不提示。按离可见区的最近距离选目标。 */
export function nearestGuide(area: Bounds, boxes: Bounds[], vp: Viewport) {
  let nearest: Bounds | undefined;
  let gap = Infinity;
  for (const box of boxes) {
    const p = worldToScreen(box, vp);
    const dx = Math.max(0, p.x - area.x - area.w, area.x - p.x - box.w * vp.zoom);
    const dy = Math.max(0, p.y - area.y - area.h, area.y - p.y - box.h * vp.zoom);
    const d = Math.hypot(dx, dy);
    if (d <= 140) return null;
    if (d < gap) { nearest = box; gap = d; }
  }
  if (!nearest) return null;
  const c = centerOf(area);
  const p = worldToScreen(centerOf(nearest), vp);
  const dx = p.x - c.x, dy = p.y - c.y;
  const t = Math.min(Math.max(0, area.w / 2 - 24) / (Math.abs(dx) || 1),
    Math.max(0, area.h / 2 - 24) / (Math.abs(dy) || 1));
  return { x: c.x + dx * t, y: c.y + dy * t, angle: Math.atan2(dy, dx), target: nearest };
}

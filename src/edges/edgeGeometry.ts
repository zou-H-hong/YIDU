import { facingSide, sidePoint, type PortNode } from '../store/groups';
import type { AnchorTarget, Edge, Vec2 } from '../store/types';
import { anchorRegistry } from '../anchors/AnchorRegistry';
import { useCanvasStore } from '../store/canvasStore';

export interface ResolvedEndpoint {
  point: Vec2;
  /** true = 锚点词已丢失，退化为块边缘虚线桩 */
  orphan: boolean;
  blockId?: string;
  anchorId?: string;
}

interface BlockRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 块的世界矩形（高度从 DOM 量，因 text 块 h 可能为 auto） */
export function getBlockWorldRect(block: PortNode): BlockRect {
  if(block.kind==='group')return {...block.pos,...block.size};
  let h = typeof block.size.h === 'number' ? block.size.h : 120;
  const el = document.querySelector(`[data-block-id="${block.id}"]`);
  if (el) {
    const zoom = useCanvasStore.getState().viewport.zoom;
    const r = el.getBoundingClientRect();
    if (r.height > 0) h = r.height / zoom;
  }
  return { x: block.pos.x, y: block.pos.y, w: block.size.w as number, h };
}

export type BlockSide = 'top' | 'right' | 'bottom' | 'left';

export interface SnapPort {
  blockId: string;
  side: BlockSide;
  point: Vec2;
}

export const BLOCK_SIDES: BlockSide[] = ['top', 'right', 'bottom', 'left'];

export function getBlockPortPoint(block: PortNode, side: BlockSide): Vec2 {
  return sidePoint(getBlockWorldRect(block),side);
}

export function findNearestPort(
  world: Vec2,
  blocks: PortNode[],
  opts?: { excludeBlockId?: string; snapRadius?: number },
): SnapPort | null {
  const radius = opts?.snapRadius ?? 26;
  const maxD2 = radius * radius;
  let best: SnapPort | null = null;
  let bestD2 = maxD2;
  for (const b of blocks) {
    if (opts?.excludeBlockId && b.id === opts.excludeBlockId) continue;
    const rect=getBlockWorldRect(b);
    for (const side of BLOCK_SIDES) {
      const point = sidePoint(rect, side);
      const d2 = (point.x - world.x) ** 2 + (point.y - world.y) ** 2;
      if (d2 <= bestD2) {
        bestD2 = d2;
        best = { blockId: b.id, side, point };
      }
    }
  }
  return best;
}

/** 射线与矩形边界的交点（从中心朝 target），用于块侧自动吸附 */
function rectBoundaryToward(rect: BlockRect, toward: Vec2): Vec2 {
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const dx = toward.x - cx;
  const dy = toward.y - cy;
  if (dx === 0 && dy === 0) return { x: cx, y: cy };
  const sx = dx !== 0 ? rect.w / 2 / Math.abs(dx) : Infinity;
  const sy = dy !== 0 ? rect.h / 2 / Math.abs(dy) : Infinity;
  const s = Math.min(sx, sy);
  return { x: cx + dx * s, y: cy + dy * s };
}

/**
 * 解析连线端点为世界坐标。
 * other：另一端的世界坐标（用于选近侧/吸附方向）。
 */
export function resolveEndpoint(
  target: AnchorTarget,
  blocks: PortNode[],
  other: Vec2 | null,
): ResolvedEndpoint | null {
  switch (target.type) {
    case 'text': {
      const block = blocks.find((b) => b.id === target.blockId);
      if (!block) return null;
      const m = anchorRegistry.getMeasurement(target.anchorId);
      if (!m) {
        // 孤儿：吸附到块右缘
        const r = getBlockWorldRect(block);
        return {
          point: { x: r.x + r.w, y: r.y + Math.min(r.h / 2, 60) },
          orphan: true,
          blockId: block.id,
          anchorId: target.anchorId,
        };
      }
      const start = { x: block.pos.x + m.startLocal.x, y: block.pos.y + m.startLocal.y };
      const end = { x: block.pos.x + m.endLocal.x, y: block.pos.y + m.endLocal.y };
      // 折叠时隐藏的词句仍挂在框边，展开后自动回到原词。
      if (typeof block.size.h === 'number' || (block.kind === 'text' && !block.freeText)) {
        const bottom = block.pos.y + getBlockWorldRect(block).h;
        start.y = Math.max(block.pos.y, Math.min(bottom, start.y));
        end.y = Math.max(block.pos.y, Math.min(bottom, end.y));
      }
      // 选离另一端更近的一侧
      if (other) {
        const dS = (start.x - other.x) ** 2 + (start.y - other.y) ** 2;
        const dE = (end.x - other.x) ** 2 + (end.y - other.y) ** 2;
        return { point: dS < dE ? start : end, orphan: false, blockId: block.id, anchorId: target.anchorId };
      }
      return { point: end, orphan: false, blockId: block.id, anchorId: target.anchorId };
    }
    case 'block': {
      const block = blocks.find((b) => b.id === target.blockId);
      if (!block) return null;
      const r = getBlockWorldRect(block);
      const toward = other ?? { x: r.x + r.w + 100, y: r.y + r.h / 2 };
      const side = target.side ?? 'auto';
      const point=side==='auto'?rectBoundaryToward(r,toward):sidePoint(r,side);
      return { point, orphan: false, blockId: block.id };
    }
    case 'point':
      return { point: { ...target.pos }, orphan: false };
    case 'image-region': {
      const block = blocks.find((b) => b.id === target.blockId);
      if (!block || block.kind !== 'image') return null;
      const region = block.regions?.find((rg) => rg.id === target.regionId);
      if (!region) return null;
      const r = getBlockWorldRect(block);
      return {
        point: {
          x: r.x + (region.rect.x + region.rect.w / 2) * r.w,
          y: r.y + (region.rect.y + region.rect.h / 2) * r.h,
        },
        orphan: false,
        blockId: block.id,
      };
    }
  }
}

export interface EdgeCurve {
  path: string;
  start: Vec2;
  end: Vec2;
  segment?: number;
  controls?: [Vec2, Vec2];
  /** label 位置（t=0.5） */
  mid: Vec2;
  /** 末端切线角（箭头用） */
  startAngle: number;
  endAngle: number;
  startPoint: Vec2;
  endPoint: Vec2;
}

/**
 * 三次贝塞尔连线。curvature 控制弯曲度。
 * （phase2 测试依赖此签名，勿改）
 */
export function buildEdgeCurve(a: Vec2, b: Vec2, curvature: number): EdgeCurve {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy) || 1;
  const nx = -dy / dist;
  const ny = dx / dist;
  const k = dist * curvature;
  const c1 = { x: a.x + dx * 0.25 + nx * k, y: a.y + dy * 0.25 + ny * k };
  const c2 = { x: a.x + dx * 0.75 + nx * k, y: a.y + dy * 0.75 + ny * k };

  return cubic(a, b, c1, c2);
}

function cubic(a: Vec2, b: Vec2, c1: Vec2, c2: Vec2): EdgeCurve {
  // t=0.5 中点
  const mid = {
    x: (a.x + 3 * c1.x + 3 * c2.x + b.x) / 8,
    y: (a.y + 3 * c1.y + 3 * c2.y + b.y) / 8,
  };
  // 末端切线（c2 → b）
  const endAngle = Math.atan2(b.y - c2.y, b.x - c2.x);

  const path = `M${a.x} ${a.y} C${c1.x} ${c1.y},${c2.x} ${c2.y},${b.x} ${b.y}`;
  return { path, start: a, end: b, mid, controls: [c1, c2], startAngle: Math.atan2(a.y-c1.y,a.x-c1.x), endAngle, startPoint: a, endPoint: b };
}

/**
 * Catmull-Rom 平滑多段贝塞尔：过 [from, ...points, to]。
 * points 空时委托 buildEdgeCurve（单段弧）。
 */
export function buildEdgePath(a: Vec2, b: Vec2, points: Vec2[] | undefined, curvature: number): EdgeCurve {
  if (!points || points.length === 0) return buildEdgeCurve(a, b, curvature);

  const pts = [a, ...points, b];
  // 端点复制一份作虚拟控制点，保证曲线从 a 出发到 b 结束
  const p = [pts[0], ...pts, pts[pts.length - 1]];
  const segs: string[] = [];
  let totalLen = 0;
  const segLens: number[] = [];
  const segsData: Array<{ c1: Vec2; c2: Vec2; end: Vec2 }> = [];

  for (let i = 1; i < p.length - 2; i++) {
    const p0 = p[i - 1];
    const p1 = p[i];
    const p2 = p[i + 1];
    const p3 = p[i + 2];
    // 平分相邻线段的方向，按当前段长度延伸手柄，短段不会被长段拉出尖弯。
    const tangent = (l: Vec2, m: Vec2, r: Vec2, distance: number) => {
      const left = Math.hypot(m.x - l.x, m.y - l.y) || 1;
      const right = Math.hypot(r.x - m.x, r.y - m.y) || 1;
      const x = (m.x - l.x) / left + (r.x - m.x) / right;
      const y = (m.y - l.y) / left + (r.y - m.y) / right;
      const scale = distance / Math.max(1, Math.hypot(x, y));
      return { x: m.x + x * scale, y: m.y + y * scale };
    };
    const reach = Math.hypot(p2.x - p1.x, p2.y - p1.y) * .4;
    const c1 = tangent(p0, p1, p2, reach);
    const c2 = tangent(p1, p2, p3, -reach);
    segsData.push({ c1, c2, end: p2 });
    // 近似弧长（控制点折线）
    const len = Math.hypot(c1.x - p1.x, c1.y - p1.y) + Math.hypot(c2.x - c1.x, c2.y - c1.y) + Math.hypot(p2.x - c2.x, p2.y - c2.y);
    segLens.push(len);
    totalLen += len;
    segs.push(`C${c1.x} ${c1.y},${c2.x} ${c2.y},${p2.x} ${p2.y}`);
  }

  // 末端切线
  const last = segsData[segsData.length - 1];
  const endAngle = Math.atan2(b.y - last.c2.y, b.x - last.c2.x);

  // label 中点：累计弧长取 50% 处所在段的贝塞尔中点（近似即可）
  let segment = 0;
  let acc = 0;
  let mid: Vec2 = { ...b };
  const half = totalLen / 2;
  for (let i = 0; i < segsData.length; i++) {
    if (acc + segLens[i] >= half || i === segsData.length - 1) {
      segment = i;
      const s = i === 0 ? a : segsData[i - 1].end;
      const { c1, c2, end } = segsData[i];
      mid = {
        x: (s.x + 3 * c1.x + 3 * c2.x + end.x) / 8,
        y: (s.y + 3 * c1.y + 3 * c2.y + end.y) / 8,
      };
      break;
    }
    acc += segLens[i];
  }

  return {
    segment,
    path: `M${a.x} ${a.y} ${segs.join(' ')}`,
    start: a,
    end: b,
    mid,
    startAngle: Math.atan2(a.y-segsData[0].c1.y,a.x-segsData[0].c1.x),
    endAngle,
    startPoint: a,
    endPoint: b,
  };
}

const outward = {
  top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 }, right: { x: 1, y: 0 },
};

function normal(target: AnchorTarget, p: Vec2, blocks: PortNode[]) {
  if (target.type !== 'block') return null;
  if (target.side && target.side !== 'auto') return outward[target.side];
  const block = blocks.find(b => b.id === target.blockId);
  if (!block) return null;
  if (Math.abs(p.x - block.pos.x) < .01) return outward.left;
  if (Math.abs(p.x - block.pos.x - block.size.w) < .01) return outward.right;
  return p.y <= block.pos.y + .01 ? outward.top : outward.bottom;
}

// 固定端口朝向与拉线方向相反时，先从框外拐过最近的角，避免沿原路折返穿过正文。
function turnAround(target: AnchorTarget, p: Vec2, other: Vec2, n: Vec2 | null, blocks: PortNode[]) {
  if (!n || target.type !== 'block' || !target.side || target.side === 'auto') return [];
  const dx = other.x - p.x, dy = other.y - p.y;
  const back = -(dx * n.x + dy * n.y);
  if (back <= 0) return [];
  const block = blocks.find(b => b.id === target.blockId);
  if (!block) return [];
  const rect = getBlockWorldRect(block);
  const width = n.x ? rect.w : rect.h;
  const half = (n.x ? rect.h : rect.w) / 2;
  const side = n.x ? dy : dx;
  if (back < width && Math.abs(side) <= half) return [];
  const offset = (side > 0 ? 1 : -1) * (half + 30);
  const at = (along: number, across: number) => ({
    x: p.x + along * n.x + across * Math.abs(n.y),
    y: p.y + along * n.y + across * Math.abs(n.x),
  });
  const turn = [at(32, 0), at(32, offset)];
  if (back >= width && Math.abs(side) <= half + 30) turn.push(at(-width, offset));
  return turn;
}

// 沿两端的连线建立局部坐标，转向时弧度和箭头一起旋转。
function freeArc(a: Vec2, b: Vec2, curvature: number) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const bend = Math.min(1, 600 / (Math.hypot(dx, dy) || 1)) * curvature * 1.24;
  const control = (t: number) => ({
    x: a.x + t * dx - dy * bend, y: a.y + t * dy + dx * bend,
  });
  return cubic(a, b, control(.2), control(.74));
}

// Shift 拖动等价于把第一个节点放在靠近弦中点的位置，随后仍能自由拖动。
export function waveNode(a: Vec2, b: Vec2): Vec2 {
  const dx = b.x - a.x, dy = b.y - a.y;
  const offset = .066 * Math.min(1, 600 / (Math.hypot(dx, dy) || 1));
  return { x: a.x + dx * .493 - dy * offset, y: a.y + dy * .493 + dx * offset };
}

// 节点靠近弦时逐渐过渡到一深一浅的反弯，共用切线，缩短靠近端点的手柄。
function freeBend(base: EdgeCurve, node: Vec2, handles: Vec2[]) {
  const { start: a, end: b, mid } = base;
  const dx = b.x - a.x, dy = b.y - a.y;
  const span = Math.hypot(dx, dy) || 1;
  const height = (p: Vec2) => ((p.y - a.y) * dx - (p.x - a.x) * dy) / span;
  const rise = height(mid);
  const range = rise - height(waveNode(a, b));
  if (range <= 0) return handles;
  const t = Math.max(0, Math.min(1, (rise - Math.abs(height(node))) / range));
  if (!t) return handles;
  const mix = t * t * (3 - 2 * t);
  const scale = Math.min(1, 600 / span);
  const reach = (p: Vec2) => Math.min(1, 2.1 * Math.hypot(p.x - node.x, p.y - node.y) / span);
  const join = (k: number) => ({
    x: node.x + k * (.14 * dx + .077 * scale * dy),
    y: node.y + k * (.14 * dy - .077 * scale * dx),
  });
  const outer = (p: Vec2, along: number, across: number) => ({
    x: p.x + along * (node.x - p.x) - across * reach(p) * scale * dy,
    y: p.y + along * (node.y - p.y) + across * reach(p) * scale * dx,
  });
  const wave = [outer(a, .36, .11), join(-reach(a)), join(reach(b)), outer(b, .334, -.078)];
  return handles.map((p, i) => ({
    x: p.x + (wave[i].x - p.x) * mix,
    y: p.y + (wave[i].y - p.y) * mix,
  }));
}

// 预览、落线、重新定位共用。保留人工节点和 AI 关联线已有的路径规则。
export function routeEdge(source: AnchorTarget, target: AnchorTarget, blocks: PortNode[], edge?: Partial<Pick<Edge, 'style' | 'kind' | 'points'>>):
  { from: ResolvedEndpoint; to: ResolvedEndpoint; curve: EdgeCurve } | null {
  // AI 保留词句锚点数据用于追溯，但只在所属块的四边中点出入。
  if (edge?.kind === 'ai') {
    const center = (t: AnchorTarget) => {
      if (t.type === 'point') return t.pos;
      const block = blocks.find(b => b.id === t.blockId);
      if (!block) return null;
      const r = getBlockWorldRect(block);
      return {x:r.x+r.w/2,y:r.y+r.h/2};
    };
    const a = center(source), b = center(target);
    if (!a || !b) return null;
    if (source.type !== 'point') source = {type:'block', blockId:source.blockId,side:facingSide(a,b)};
    if (target.type !== 'point') target = {type:'block', blockId:target.blockId,side:facingSide(b,a)};
  }
  const initial = resolveEndpoint(source, blocks, null);
  if (!initial) return null;
  const to = resolveEndpoint(target, blocks, initial.point);
  if (!to) return null;
  const from = edge?.kind === 'ai' ? initial : resolveEndpoint(source, blocks, to.point) ?? initial;
  const a = from.point, b = to.point;
  const curvature = edge?.style?.curvature ?? 0.25;
  if (edge?.kind === 'ai') {
    const dx = b.x - a.x, dy = b.y - a.y;
    const u = normal(source,a,blocks), v = normal(target,b,blocks);
    const handle = (p:Vec2, n:Vec2|null, sign:number) => {
      if (!n) return {x:p.x+sign*dx/3, y:p.y+sign*dy/3};
      const span = Math.abs(dx*n.x+dy*n.y);
      const reach = Math.max(12, Math.min(220, span*.48 + Math.abs(dx*n.y-dy*n.x)*.13));
      return {x:p.x + reach*n.x,y:p.y + reach*n.y};
    };
    return {from,to,curve:cubic(a,b,handle(a,u,1),handle(b,v,-1))};
  }
  if (edge?.style?.shape === 'straight' || edge?.style?.shape === 'horizontal') {
    const endAngle = Math.atan2(b.y-a.y,b.x-a.x);
    return {from,to,curve:{path:`M${a.x} ${a.y} L${b.x} ${b.y}`, start:a,end:b,startPoint:a,endPoint:b,
      mid:{x:(a.x+b.x)/2,y:(a.y+b.y)/2}, startAngle:endAngle+Math.PI, endAngle}};
  }
  if (edge?.points?.length === 1) {
    // 在原三次曲线正中精确拆分，首次加点不改变轮廓。拖动节点时两侧切线同步平移。
    const base = routeEdge(source, target, blocks, { ...edge, points: [] })?.curve;
    if (base?.controls) {
      const [c, d] = base.controls;
      const node = edge.points[0];
      const lerp = (p: Vec2, q: Vec2) => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
      const ac = lerp(a, c), cd = lerp(c, d), db = lerp(d, b);
      const dx = node.x - base.mid.x, dy = node.y - base.mid.y;
      // 节点偏离原线越远，切线越向长弧过渡。用两段共用的方向维持平滑连接。
      const span = Math.hypot(b.x - a.x, b.y - a.y);
      const blend = Math.min(1, Math.hypot(dx, dy) / Math.max(32, span * .38));
      const tangent = (dir: number, old: Vec2, end: Vec2) => {
        const reach = Math.min(.36, Math.hypot(node.x - end.x, node.y - end.y) * .5 / (span || 1));
        return {
          x: old.x + dx + blend * (node.x + dir * reach * (b.x - a.x) - old.x - dx),
          y: old.y + dy + blend * (node.y + dir * reach * (b.y - a.y) - old.y - dy),
        };
      };
      const ease = (p: Vec2) => ({ x: p.x + .52 * dx, y: p.y + .52 * dy });
      const handles = [ease(ac), tangent(-1, lerp(ac, cd), a), tangent(1, lerp(cd, db), b), ease(db)];
      const [c1, c2, c3, c4] = source.type === 'point' && target.type === 'point'
        ? freeBend(base, node, handles) : handles;
      const left = cubic(a, node, c1, c2);
      const right = cubic(node, b, c3, c4);
      const first = Math.hypot(a.x - node.x, a.y - node.y) >= Math.hypot(b.x - node.x, b.y - node.y);
      const curve: EdgeCurve = {
        start: a, end: b, startPoint: a, endPoint: b, startAngle: left.startAngle, endAngle: right.endAngle,
        mid: first ? left.mid : right.mid, segment: first ? 0 : 1,
        path: left.path + ' ' + right.path.slice(right.path.indexOf('C')),
      };
      return { from, to, curve };
    }
  }
  if (edge?.points?.length) {
    return { from, to, curve: buildEdgePath(a, b, edge.points, curvature) };
  }
  if (source.type === 'point' && target.type === 'point') {
    return { from, to, curve: freeArc(a, b, curvature) };
  }
  const dx = b.x - a.x, dy = b.y - a.y;
  const length = Math.hypot(dx, dy) || 1;
  const u = normal(source, a, blocks), v = normal(target, b, blocks);
  const turns = [...turnAround(source, a, b, u, blocks), ...turnAround(target, b, a, v, blocks).reverse()];
  if (turns.length) {
    const curve = buildEdgePath(a, b, turns, curvature);
    // 自动绕角只参与渲染，用户添加的首个节点始终属于原线段。
    return { from, to, curve: { ...curve, segment: 0 } };
  }
  // 从选中的词句出发时，尽快离开文字基线，给相邻文字留出编辑空间。
  if (source.type === 'text' && !v) {
    return { from, to, curve: buildEdgeCurve(a, b, Math.min(curvature * 1.16, 112 / length)) };
  }
  // 端口沿框外法线出入。斜向连接逐渐转为 S 弯，近平行保留浅弧，限制长线拱高。
  const reach = Math.min(length * .48, 195);
  const alongX = dx * dx / (length * length);
  const bend = Math.min(length * .72, 310) * curvature * (.74 + .26 * (2 * alongX - 1) ** 2);
  const handle = (p: Vec2, n: Vec2 | null, sign: number) => {
    if (n) {
      const bow = u && v && u.x === -v.x && u.y === -v.y
        ? bend * .65 * Math.exp(-Math.abs(dx * n.y - dy * n.x) / 80) : 0;
      return { x: p.x + n.x * reach - dy / length * bow, y: p.y + n.y * reach + dx / length * bow };
    }
    const horizontal = u ? Math.abs(u.x) : v ? Math.abs(v.x) : alongX;
    return {
      x: p.x + sign * dx * (.16 + .18 * horizontal) - dy / length * bend,
      y: p.y + sign * dy * (.34 - .18 * horizontal) + dx / length * bend,
    };
  };
  return { from, to, curve: cubic(a, b, handle(a, u, 1), handle(b, v, -1)) };
}

import rough from 'roughjs';
import type { Drawable } from 'roughjs/bin/core';

/**
 * rough.js 固定 seed 封装：同一条边反复重绘形状不跳变。
 */
const gen = rough.generator();

function opsToPath(d: Drawable): string {
  let out = '';
  for (const set of d.sets) {
    if (set.type !== 'path') continue;
    for (const op of set.ops) {
      const d0 = op.data;
      switch (op.op) {
        case 'move':
          out += `M${d0[0]} ${d0[1]}`;
          break;
        case 'lineTo':
          out += `L${d0[0]} ${d0[1]}`;
          break;
        case 'bcurveTo':
          out += `C${d0[0]} ${d0[1]},${d0[2]} ${d0[3]},${d0[4]} ${d0[5]}`;
          break;
      }
    }
  }
  return out;
}

/** 手绘直线路径 */
export function sketchLinePath(x1: number, y1: number, x2: number, y2: number, seed: number): string {
  return opsToPath(gen.line(x1, y1, x2, y2, { seed, roughness: 1.4, bowing: 1 }));
}

/** 手绘折线/曲线路径（点序列） */
export function sketchCurvePath(points: Array<[number, number]>, seed: number): string {
  return opsToPath(gen.curve(points, { seed, roughness: 1.2, bowing: 0.8 }));
}

/** 手绘矩形边框 */
export function sketchRectPath(x: number, y: number, w: number, h: number, seed: number): string {
  return opsToPath(gen.rectangle(x, y, w, h, { seed, roughness: 1.6, bowing: 1.2 }));
}

/** 手绘圆 */
export function sketchCirclePath(cx: number, cy: number, r: number, seed: number): string {
  return opsToPath(gen.circle(cx, cy, r * 2, { seed, roughness: 1.2 }));
}

/**
 * 手绘箭头：在终点按切线方向画两笔。
 */
export function sketchArrowHeadPath(
  tipX: number,
  tipY: number,
  angle: number,
  size: number,
  seed: number,
): string {
  const a1 = angle + Math.PI * 0.82;
  const a2 = angle - Math.PI * 0.82;
  const x1 = tipX + Math.cos(a1) * size;
  const y1 = tipY + Math.sin(a1) * size;
  const x2 = tipX + Math.cos(a2) * size;
  const y2 = tipY + Math.sin(a2) * size;
  return sketchLinePath(tipX, tipY, x1, y1, seed) + sketchLinePath(tipX, tipY, x2, y2, seed + 1);
}

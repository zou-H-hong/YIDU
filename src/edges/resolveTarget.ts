import { getEditor, getAllEditors } from '../editor/editorRegistry';
import { newId } from '../utils/id';
import { useCanvasStore } from '../store/canvasStore';
import { screenToWorld } from '../canvas/coords';
import type { AnchorTarget, Vec2 } from '../store/types';

/**
 * 把屏幕点击解析为连线目标：
 * - 点在文字上 → 词/句级锚点（用 posAtCoords 直接取文档位置，再按词边界扩展；已有 mark 复用）
 * - 点在块的非文字区 → 块级目标
 * - 点在空白 → 自由点
 * 由视口层统一调用（跨 SVG/HTML 层的拖放落点也能解析）。
 */
export function resolveClickTarget(clientX: number, clientY: number, previewFrom?: Vec2): AnchorTarget {
  // 1) 词/句级：从点击坐标反查文档位置
  const dbg: Record<string, unknown> = { clientX, clientY, editors: getAllEditors().length, perEditor: [] };
  const blockEl = document.elementsFromPoint(clientX, clientY)
    .find(el => el.hasAttribute('data-block-id')) as HTMLElement | undefined;
  for (const { blockId, editor } of getAllEditors()) {
    if (blockId !== blockEl?.dataset.blockId) continue;
    const resolved = editor.view.posAtCoords({ left: clientX, top: clientY });
    (dbg.perEditor as unknown[]).push({ blockId, resolved: resolved ? { pos: resolved.pos, inside: resolved.inside } : null });
    if (!resolved || resolved.inside < 0) continue;

    const pos = resolved.pos;
    const $pos = editor.state.doc.resolve(pos);
    const parent = $pos.parent;
    const parentStart = $pos.start();

    // 在该段落纯文本里按词边界扩展
    let text = '';
    const offsets: Array<{ tStart: number; tEnd: number; nodeFrom: number }> = [];
    parent.forEach((node, offset) => {
      if (!node.isText) return;
      const nodeFrom = parentStart + offset;
      const tStart = text.length;
      text += node.text ?? '';
      offsets.push({ tStart, tEnd: text.length, nodeFrom });
    });

    if (!text.length) continue;
    const rel = Math.max(0, Math.min(pos - parentStart, text.length));

    // 词边界
    let s = rel;
    let e = rel;
    try {
      const Seg = (Intl as unknown as {
        Segmenter: new (l: string, o: { granularity: string }) => {
          segment: (t: string) => Iterable<{ index: number; segment: string }>;
        };
      }).Segmenter;
      for (const seg of new Seg('zh', { granularity: 'word' }).segment(text)) {
        if (!seg.segment.trim()) continue;
        const from = seg.index;
        const to = seg.index + seg.segment.length;
        if (rel >= from && rel <= to) {
          s = from;
          e = to;
          break;
        }
      }
    } catch {
      // 无 Segmenter：取单字符
      s = Math.max(0, Math.min(rel, text.length - 1));
      e = s + 1;
    }
    if (s === e) {
      s = Math.max(0, Math.min(rel, text.length - 1));
      e = s + 1;
    }

    // 文本偏移 → 文档位置
    const toDocPos = (abs: number): number => {
      for (const o of offsets) {
        if (abs >= o.tStart && abs <= o.tEnd) return o.nodeFrom + (abs - o.tStart);
      }
      return parentStart + abs;
    };
    const from = toDocPos(s);
    const to = toDocPos(e);
    if (from >= to) continue;

    // 已有 anchor mark 复用 id
    let existingId: string | null = null;
    editor.state.doc.nodesBetween(from, to, (node, nPos) => {
      if (!node.isText) return true;
      const m = node.marks.find((mk) => mk.type.name === 'anchor');
      if (m && nPos <= from && nPos + node.nodeSize >= to) {
        existingId = m.attrs.id as string;
      }
      return true;
    });
    if (existingId) {
      dbg.outcome = 'text-anchor-reuse';
      (window as unknown as Record<string, unknown>).__lastResolve = dbg;
      return { type: 'text', blockId, anchorId: existingId };
    }

    if (previewFrom) {
      // 悬停时只量测，不创建 mark，也不改动选区。
      const range = document.createRange();
      const a = editor.view.domAtPos(from, 1), b = editor.view.domAtPos(to, -1);
      range.setStart(a.node, a.offset);
      range.setEnd(b.node, b.offset);
      const rects = Array.from(range.getClientRects()).filter(r => r.width && r.height);
      if (!rects.length) break;
      const vp = useCanvasStore.getState().viewport;
      const first = rects[0], last = rects[rects.length - 1];
      const start = screenToWorld({ x: first.left, y: first.y + first.height / 2 }, vp);
      const end = screenToWorld({ x: last.right, y: last.y + last.height / 2 }, vp);
      start.x -= 2;
      end.x += 2;
      const distance = (p: Vec2) => Math.hypot(p.x - previewFrom.x, p.y - previewFrom.y);
      return { type: 'point', pos: distance(start) < distance(end) ? start : end };
    }

    const anchorId = newId();
    const ok = editor
      .chain()
      .setTextSelection({ from, to })
      .setAnchor(anchorId)
      .run();
    dbg.outcome = ok ? 'text-anchor' : 'chain-failed';
    (window as unknown as Record<string, unknown>).__lastResolve = dbg;
    if (ok) {
      return { type: 'text', blockId, anchorId };
    }
    // 落到块级
  }

  // 2) 块级
  if (blockEl?.dataset.blockId) {
    dbg.outcome = 'block';
    (window as unknown as Record<string, unknown>).__lastResolve = dbg;
    return { type: 'block', blockId: blockEl.dataset.blockId, side: 'auto' };
  }

  // 3) 自由点
  const vp = useCanvasStore.getState().viewport;
  const world = screenToWorld({ x: clientX, y: clientY }, vp);
  dbg.outcome = 'point';
  (window as unknown as Record<string, unknown>).__lastResolve = dbg;
  return { type: 'point', pos: world };
}

export { getEditor };

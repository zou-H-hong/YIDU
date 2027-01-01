import type { AnchorId, AnchorMeasurement, BlockId, Vec2 } from '../store/types';
import { useCanvasStore } from '../store/canvasStore';

export interface LocalRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface BlockAnchorInfo {
  anchorId: AnchorId;
  localRects: LocalRect[];
  startLocal: Vec2;
  endLocal: Vec2;
  /** 量测时的文本内容（供 quote 恢复） */
  quote: string;
}

/**
 * ⭐ 锚点量测引擎。
 * - 锚点身份 = ProseMirror mark（随文本漂移，持久化在 doc 里）
 * - 几何 = span 的 getClientRects() 量测，缓存在「块内局部坐标」
 * - 移动块 / 画布 pan/zoom 不需重算（端点 = block.pos + local）
 * - 内容编辑 / 块宽变化 / 字体加载 后需重算（脏集合 + rAF 合帧）
 */
class AnchorRegistry {
  /** anchorId → 量测 */
  private measurements = new Map<AnchorId, AnchorMeasurement>();
  /** blockId → 该块内所有锚点 id */
  private blockAnchors = new Map<BlockId, Set<AnchorId>>();
  /** blockId → 块内容 DOM 元素（ProseMirror 根） */
  private blockEls = new Map<BlockId, HTMLElement>();
  private dirtyBlocks = new Set<BlockId>();
  private rafId: number | null = null;
  private version = 0;
  private listeners = new Set<() => void>();

  // ---- 注册 ----
  registerBlock(blockId: BlockId, el: HTMLElement) {
    this.blockEls.set(blockId, el);
    this.invalidateBlock(blockId);
  }

  unregisterBlock(blockId: BlockId) {
    this.blockEls.delete(blockId);
    this.dirtyBlocks.delete(blockId);
    const ids = this.blockAnchors.get(blockId);
    if (ids) for (const id of ids) this.measurements.delete(id);
    this.blockAnchors.delete(blockId);
    this.notify();
  }

  // ---- 失效 & 合帧量测 ----
  invalidateBlock(blockId: BlockId) {
    this.dirtyBlocks.add(blockId);
    this.scheduleMeasure();
  }

  invalidateAll() {
    for (const id of this.blockEls.keys()) this.dirtyBlocks.add(id);
    this.scheduleMeasure();
  }

  private scheduleMeasure() {
    if (this.rafId != null) return;
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      this.measureDirty();
    });
  }

  private measureDirty() {
    const zoom = useCanvasStore.getState().viewport.zoom;
    for (const blockId of this.dirtyBlocks) {
      const el = this.blockEls.get(blockId);
      if (!el) continue;
      this.measureBlock(blockId, el, zoom);
    }
    this.dirtyBlocks.clear();
    this.notify();
  }

  private measureBlock(blockId: BlockId, el: HTMLElement, zoom: number) {
    const root = el.closest('.text-block') as HTMLElement | null;
    if (!root) return;
    const rootRect = root.getBoundingClientRect();
    const spans = el.querySelectorAll<HTMLElement>('span[data-anchor-id]');
    const byId = new Map<AnchorId, HTMLElement[]>();
    spans.forEach((s) => {
      const id = s.getAttribute('data-anchor-id')!;
      const arr = byId.get(id) ?? [];
      arr.push(s);
      byId.set(id, arr);
    });

    // 旧的该块锚点集合
    const oldIds = this.blockAnchors.get(blockId) ?? new Set();
    const newIds = new Set<AnchorId>();

    byId.forEach((spanList, anchorId) => {
      const localRects: LocalRect[] = [];
      let quote = '';
      for (const span of spanList) {
        quote += span.textContent ?? '';
        const rects = span.getClientRects();
        for (let i = 0; i < rects.length; i++) {
          const r = rects[i];
          if (r.width === 0 && r.height === 0) continue;
          localRects.push({
            x: (r.left - rootRect.left) / zoom,
            y: (r.top - rootRect.top) / zoom,
            w: r.width / zoom,
            h: r.height / zoom,
          });
        }
      }
      if (localRects.length === 0) return;
      const first = localRects[0];
      const last = localRects[localRects.length - 1];
      const startLocal = { x: first.x - 2, y: first.y + first.h / 2 };
      const endLocal = { x: last.x + last.w + 2, y: last.y + last.h / 2 };
      this.measurements.set(anchorId, {
        anchorId,
        blockId,
        localRects,
        startLocal,
        endLocal,
        version: ++this.version,
      });
      // quote 单独存（measurement 类型已固定，用旁路 map）
      this.quotes.set(anchorId, quote);
      newIds.add(anchorId);
    });

    // 消失的锚点（mark 被删）→ 清除量测（边渲染时会走孤儿路径）
    for (const id of oldIds) {
      if (!newIds.has(id)) {
        this.measurements.delete(id);
        this.quotes.delete(id);
      }
    }
    this.blockAnchors.set(blockId, newIds);
  }

  private quotes = new Map<AnchorId, string>();

  // ---- 查询 ----
  getMeasurement(anchorId: AnchorId): AnchorMeasurement | undefined {
    return this.measurements.get(anchorId);
  }

  getQuote(anchorId: AnchorId): string {
    return this.quotes.get(anchorId) ?? '';
  }

  getAnchorsByBlock(blockId: BlockId): BlockAnchorInfo[] {
    const ids = this.blockAnchors.get(blockId);
    if (!ids) return [];
    const out: BlockAnchorInfo[] = [];
    ids.forEach((id) => {
      const m = this.measurements.get(id);
      if (m) {
        out.push({
          anchorId: id,
          localRects: m.localRects,
          startLocal: m.startLocal,
          endLocal: m.endLocal,
          quote: this.quotes.get(id) ?? '',
        });
      }
    });
    return out;
  }

  getBlockEl(blockId: BlockId): HTMLElement | undefined {
    return this.blockEls.get(blockId);
  }

  /** 调试覆盖层：全部量测结果 */
  dumpAll(): AnchorMeasurement[] {
    return [...this.measurements.values()];
  }

  // ---- 订阅（React） ----
  subscribe = (cb: () => void) => {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  };

  getVersion = () => this.version;

  private notify() {
    this.version++;
    this.listeners.forEach((l) => l());
  }

  /** 字体加载完成后全量重算 */
  watchFonts() {
    if (typeof document !== 'undefined' && 'fonts' in document) {
      document.fonts.ready.then(() => this.invalidateAll());
    }
  }
}

export const anchorRegistry = new AnchorRegistry();

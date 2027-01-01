import { create } from 'zustand';
import type { AnchorTarget, Edge, LineShape, Vec2 } from '../store/types';
import type { SnapPort } from './edgeGeometry';

export type ConnectMode = 'none' | 'connect' | 'free-ready' | 'free-draw' | 'reanchor' | 'drag-point';

export type LinePreset = LineShape | 'dashed';
const presetStyle = (preset: LinePreset): Edge['style'] => ({
  shape: preset === 'dashed' ? 'straight' : preset,
  dashed: preset === 'dashed', startCap: 'none', endCap: preset === 'curve' ? 'arrow' : 'none',
  width: 1.5, color: '#437870', curvature: .25, sketchSeed: 0,
});

interface ConnectState {
  pen: Edge['style'];
  setPen: (patch: Partial<Edge['style']>) => void;
  mode: ConnectMode;
  /** 连线起点 */
  source: AnchorTarget | null;
  /** 预览线 */
  preview: { from: Vec2; to: Vec2; target?: AnchorTarget; points?: Vec2[]; shift?: boolean } | null;
  /** 磁吸命中的块四边连接桩 */
  snappedPort: SnapPort | null;
  /** 重锚：正在重定向的端点（孤儿桩或选中线的两端） */
  reanchor: { edgeId: string; end: 'from' | 'to'; freePoint?: boolean } | null;
  /** 拖控制点 */
  pointDrag: { edgeId: string; index: number } | null;

  rollback?: () => void;
  startConnect: (source: AnchorTarget, fromPoint: Vec2, rollback?: () => void) => void;
  startFreeReady: (preset?: LinePreset) => void;
  beginFreeDraw: (source: AnchorTarget, fromPoint: Vec2) => void;
  setPreview: (to: Vec2, target: AnchorTarget, snappedPort?: SnapPort | null, points?: Vec2[], shift?:boolean) => void;
  startReanchor: (edgeId: string, end: 'from' | 'to', fromPoint: Vec2, freePoint?: boolean) => void;
  startPointDrag: (edgeId: string, index: number) => void;
  cancel: () => void;
  finish: () => void;
}

export const useConnectStore = create<ConnectState>((set, get) => ({
  pen: presetStyle('curve'),
  setPen: patch => set(s => ({ pen: { ...s.pen, ...patch } })),
  mode: 'none',
  source: null,
  preview: null,
  snappedPort: null,
  reanchor: null,
  pointDrag: null,

  startConnect: (source, fromPoint, rollback) =>
    set({
      mode: 'connect',
      source,
      rollback,
      preview: { from: fromPoint, to: fromPoint },
      snappedPort: null,
      reanchor: null,
      pointDrag: null,
    }),
  startFreeReady: (preset = 'curve') =>
    set({
      pen: presetStyle(preset),
      mode: 'free-ready',
      source: null,
      preview: null,
      snappedPort: null,
      reanchor: null,
      pointDrag: null,
    }),
  beginFreeDraw: (source, fromPoint) =>
    set({
      mode: 'free-draw',
      source,
      preview: { from: fromPoint, to: fromPoint },
      snappedPort: null,
      reanchor: null,
      pointDrag: null,
    }),
  setPreview: (to, target, snappedPort = null, points, shift) =>
    set((s) => (s.preview ? { preview: { from: s.preview.from, to, target, points, shift }, snappedPort } : { snappedPort })),
  startReanchor: (edgeId, end, fromPoint, freePoint = false) =>
    set({
      mode: 'reanchor',
      reanchor: { edgeId, end, freePoint },
      preview: { from: fromPoint, to: fromPoint },
      snappedPort: null,
      source: null,
      pointDrag: null,
    }),
  startPointDrag: (edgeId, index) =>
    set({
      mode: 'drag-point',
      pointDrag: { edgeId, index },
      source: null,
      preview: null,
      snappedPort: null,
      reanchor: null,
    }),
  cancel: () => {
    get().rollback?.();
    get().finish();
  },
  finish: () =>
    set({
      mode: 'none',
      rollback: undefined,
      source: null,
      preview: null,
      snappedPort: null,
      reanchor: null,
      pointDrag: null,
    }),
}));

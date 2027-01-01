import {useDocumentInk} from './documentInk';
import {askText} from '../utils/askText';
import { bookColor } from '../reader/documents';
import { branchPosition, branchRoute } from '../ai/branch';
import { portNodes, type PortNode, translateEdge } from '../store/groups';
import { useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import { anchorRegistry } from '../anchors/AnchorRegistry';
import { useEscape } from '../canvas/escape';
import { routeEdge } from './edgeGeometry';
import { lineInk, GlowLine } from './LineInk';
import type { Edge, Vec2 } from '../store/types';
import { useConnectStore } from './connectStore';

// 来源线在卡片下方，不会截获鼠标或盖住正文。
export function SourceLinks() {
  const blocks = useCanvasStore(s => s.blocks);
  const sources = new Map(blocks.filter(b => b.kind === 'book').map(b => [b.id,b]));
  const [,measure] = useState(0);
  const ids = blocks.filter(b => b.kind === 'book' || b.kind === 'quote').map(b => b.id).join(',');
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => measure(v => v + 1));
    document.querySelectorAll('[data-book-block],[data-quote-block]').forEach(el => observer.observe(el));
    return () => observer.disconnect();
  }, [ids]);
  if (!sources.size) return null;
  return <svg className="layer-edges layer-sources" aria-hidden="true">
    <g transform="translate(50000, 50000)">
      {/* 摘录与来源的关系已存在于书块数据，不重复写入，也无需调用 AI。 */}
      {blocks.map(q => {
        if (q.kind !== 'quote') return null;
        const book = sources.get(q.bookBlockId);
        if (book?.kind !== 'book') return null;
        const route = routeEdge(
          {type:'block', blockId:book.id, side:'auto'}, {type:'block', blockId:q.id, side:'auto'},
          [book,q], {kind:'ai'});
        return route && <GlowLine key={q.id} id={q.id} source curve={route.curve} accent={bookColor(book)} width={1.6} />;
      })}
    </g>
  </svg>;
}

const AI_COLOR = 'var(--link-label)';

/**
 * SVG 连线层：
 * - annot 线：实线墨色（我的思考层）
 * - ai 线：蓝青渐变光感 + ★ 理由 label（AI 辅助层）
 * - 两层开关：layers.mine / layers.ai 过滤显隐
 * - 选中后可加点/拖点/删点（贝塞尔中途控制点）
 */
export function EdgeLayer() {
  const ink=useDocumentInk();
  const content=useCanvasStore(s=>s.blocks);
  const groups=useCanvasStore(s=>s.groups);
  const edges = useCanvasStore((s) => s.edges);
  const layers = useCanvasStore((s) => s.layers);
  const selection = useCanvasStore((s) => s.selection);
  const setSelection = useCanvasStore((s) => s.setSelection);
  const updateEdge = useCanvasStore((s) => s.updateEdge);
  const removeEdge = useCanvasStore((s) => s.removeEdge);
  const connect = useConnectStore();

  // 订阅锚点量测变化 → 重渲染
  useSyncExternalStore(anchorRegistry.subscribe, anchorRegistry.getVersion);

  const blocks=portNodes(content,layers.mine?groups:[]);
  const visibleEdges = edges.filter((e) => (e.kind === 'ai' ? layers.ai : layers.mine));
  // 选中线最后绘制，节点优先于其他线的文字和命中区。
  if (selection.type === 'edge') {
    const index = visibleEdges.findIndex(e => e.id === selection.edgeId);
    if (index >= 0) visibleEdges.push(...visibleEdges.splice(index, 1));
  }

  return (
    <svg className="layer-edges">
      {/* SVG 视口偏移 -50000，内容 g 平移 +50000 补偿，世界坐标原点不变 */}
      <g transform="translate(50000, 50000)">
      {visibleEdges.map((edge) => (
        <EdgePath
          key={edge.id}
          edge={edge}
          accent={edge.kind==='ai'?ink(edge.from.target,edge.to.target):undefined}
          blocks={blocks}
          inMarquee={selection.type === 'block' && !!selection.edgeIds?.includes(edge.id)}
          selected={selection.type === 'edge' && selection.edgeId === edge.id}
          onSelect={() => setSelection({ type: 'edge', edgeId: edge.id })}
          onLabelChange={(text) =>
            updateEdge(edge.id, {
              label: { text, t: edge.label?.t ?? 0.5, mode: edge.label?.mode ?? 'midpoint', rotate: edge.label?.rotate ?? false },
            })
          }
          onDelete={() => removeEdge(edge.id)}
          onUpdatePoints={(points) => updateEdge(edge.id, { points })}
        />
      ))}
      {/* 连线预览（柔和贝塞尔弧线 + 磁吸环） */}
      {(connect.mode === 'connect' || connect.mode === 'free-draw' || connect.mode === 'reanchor') &&
        connect.preview && (() => {
          const moving = connect.preview.target;
          if (!moving) return null;
          const existing = edges.find(e => e.id === connect.reanchor?.edgeId);
          const swap = connect.reanchor?.end === 'from';
          const source = swap ? moving : existing?.from.target ?? connect.source;
          const target = swap ? existing?.to.target : moving;
          if (!source || !target) return null;
          const style = existing?.style ?? (connect.mode === 'free-draw' ? connect.pen : {
            color:'#2b2620', width:2, curvature:.25, sketchSeed:0,
          });
          const fromPort=connect.mode==='connect' && source.type==='block';
          const draft=fromPort && target.type==='point';
          const route = draft
            ? branchRoute(source,branchPosition(source,target.pos,blocks),blocks)
            : routeEdge(source, target, blocks, existing ?? (fromPort?{kind:'ai'}:{style,points:connect.preview.points}));
          if (!route) return null;
          const { curve } = route;
          if(fromPort||existing?.kind==='ai')return <path className="edge-preview" d={curve.path} stroke={ink(source,target)??"var(--link-end)"}
            strokeWidth="1.8" fill="none" pointerEvents="none" opacity=".75"/>;
          const free = source.type === 'point' && target.type === 'point';
          const { color, width, head, tail, dash } = lineInk(curve, style, existing?.directed ?? true);
          return (
            <g style={{ pointerEvents: 'none' }}>
              <path className="edge-preview" d={curve.path} stroke={color} strokeWidth={width}
                fill="none" strokeDasharray={dash} strokeLinecap={free ? 'butt' : 'round'} />
              {tail.d && <path className="edge-preview-start" {...tail} />}
              {head.d && <path className="edge-preview-arrow" {...head} />}
              {connect.snappedPort && (
                <circle
                  cx={connect.snappedPort.point.x}
                  cy={connect.snappedPort.point.y}
                  r={11}
                  fill="rgba(43, 95, 140, 0.16)"
                  stroke="#2b5f8c"
                  strokeWidth={2}
                />
              )}
            </g>
          );
        })()}
      </g>
    </svg>
  );
}

function EdgePath({
  edge,
  accent,
  blocks,
  selected,
  inMarquee,
  onSelect,
  onLabelChange,
  onDelete,
  onUpdatePoints,
}: {
  edge: Edge;
  accent?:string;
  blocks: PortNode[];
  selected: boolean;
  inMarquee: boolean;
  onSelect: () => void;
  onLabelChange: (text: string) => void;
  onDelete: () => void;
  onUpdatePoints: (points: Vec2[]) => void;
}) {
  const zoom = useCanvasStore(s => s.viewport.zoom);
  const repositioning = useConnectStore(s => s.reanchor?.edgeId === edge.id && !!s.preview?.target);
  const [moving, setMoving] = useState<{ x: number; y: number; original: Edge } | null>(null);
  const updateEdge = useCanvasStore(s => s.updateEdge);
  useEscape(!!moving, 50, () => {
    if (moving) updateEdge(edge.id, moving.original);
    setMoving(null);
  });
  const movable = edge.kind === 'annot' && edge.from.target.type === 'point' && edge.to.target.type === 'point';
  const [drag, setDrag] = useState<{ index: number; start: Vec2; points: Vec2[] } | null>(null);
  useEscape(!!drag, 50, () => setDrag(null));
  const points = drag?.points ?? edge.points ?? [];
  const route = routeEdge(edge.from.target, edge.to.target, blocks, drag ? { ...edge, points } : edge);
  if (!route) return null;
  const { from, to, curve } = route;
  const isOrphan = from.orphan || to.orphan;
  const isAi = edge.kind === 'ai';
  const { color, width, head, tail, dash } = lineInk(curve,edge.style,edge.directed,isAi,accent);
  const curved = !edge.style.shape || edge.style.shape === 'curve';
  const strokeColor = isOrphan ? '#8a7f70' : color;
  const actions = selected ? actionPositions(curve.mid, [from.point, ...points, to.point], curve.segment ?? 0, zoom) : null;
  const addPoint = () => {
    const next = [...points];
    next.splice(curve.segment ?? 0, 0, curve.mid);
    onUpdatePoints(next);
  };

  return (
    <g className="edge-interactive" data-edge-id={edge.id} opacity={repositioning ? 0 : 1}>
      {(selected || inMarquee) && (
        <path d={curve.path} stroke="var(--selected)" strokeWidth={width + 5}
          fill="none" opacity={0.25} style={{ pointerEvents: 'none' }} />
      )}
      {isAi ? <GlowLine id={edge.id} curve={curve} accent={accent} width={width}/> : <path
        d={curve.path}
        stroke={strokeColor}
        strokeWidth={width}
        strokeDasharray={isOrphan ? '7 6' : dash}
        fill="none"
        strokeLinecap={movable ? 'butt' : 'round'}
        data-edge-kind={edge.kind}
        style={{ pointerEvents: 'none' }}
      />}
      {/* 加宽命中区 */}
      <path
        d={movable ? [curve.path,tail.d,head.d].join(' ') : curve.path}
        stroke="transparent"
        strokeWidth={14}
        fill="none"
        style={{ cursor: movable ? 'grab' : 'pointer' }}
        onPointerDown={e => {
          if (!movable || e.button !== 0 || e.currentTarget.closest('.is-space-down,.is-placing,.is-connecting')) return;
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
          setMoving({ x: e.clientX, y: e.clientY, original: edge });
        }}
        onPointerMove={e => {
          if (!moving) return;
          const x = e.clientX - moving.x, y = e.clientY - moving.y;
          if (Math.hypot(x, y) < 3 && edge === moving.original) return;
          updateEdge(edge.id, translateEdge(moving.original, { x: x / zoom, y: y / zoom }));
        }}
        onPointerUp={() => setMoving(null)}
        onLostPointerCapture={() => setMoving(null)}
        onClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
        onDoubleClick={async(e) => {
          e.stopPropagation();
          const text = await askText('连线文字（如「导致」「因为」）', edge.label?.text ?? '');
          if (text != null) onLabelChange(text);
        }}
      />
      {tail.d && <path className="edge-start" {...tail} />}
      {head.d && <path className="edge-arrow" {...head} />}
      {/* label：骑线白底；AI 线带 ★ 理由 */}
      {((edge.label && edge.label.text) || (isAi && edge.ai?.reason)) && (
        <g className="edge-label" style={{ pointerEvents: 'none' }} transform={`translate(${curve.mid.x},${curve.mid.y})`}>
          {(() => {
            const text = isAi ? `★ ${edge.ai?.reason ?? edge.label?.text ?? ''}` : edge.label!.text;
            const w = text.length * 9 + 16;
            return (
              <>
                <rect
                  x={-w / 2}
                  y={-15}
                  width={w}
                  height={30}
                  fill={isAi ? 'var(--link-label-bg)' : 'var(--text-paper)'}
                  stroke={isAi ? accent??AI_COLOR : 'rgba(43,38,32,0.55)'}
                  strokeWidth={1}
                  rx={3}
                />
                <text
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill={isAi ? accent??AI_COLOR : '#2b2620'}
                  fontSize={isAi ? 14 : 17}
                  fontFamily="var(--font-hand)"
                  style={{ pointerEvents: 'none' }}
                >
                  {text}
                </text>
              </>
            );
          })()}
        </g>
      )}
      {/* 选中时删除按钮 */}
      {actions && (
        <g
          className="edge-delete"
          transform={`translate(${actions.del.x},${actions.del.y}) scale(${1 / zoom})`}
          style={{ cursor: 'pointer' }}
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
        >
          <title>删除连线</title>
          <circle r={11} fill="#c0392b" />
          <text textAnchor="middle" dominantBaseline="central" fill="#fff" fontSize={13}>
            ✕
          </text>
        </g>
      )}
      {/* 孤儿警示点：可拖拽重锚 */}
      {(from.orphan || to.orphan) && (
        <>
          {from.orphan && (
            <circle
              className="orphan-dot"
              cx={from.point.x}
              cy={from.point.y}
              r={7}
              fill="#c0392b"
              style={{ cursor: 'crosshair' }}
              onPointerDown={(e) => {
                e.stopPropagation();
                useConnectStore.getState().startReanchor(edge.id, 'from', to.point);
                try {
                  (e.target as Element).setPointerCapture?.(e.pointerId);
                } catch {
                  /* 捕获失败不影响重锚 */
                }
              }}
            />
          )}
          {to.orphan && (
            <circle
              className="orphan-dot"
              cx={to.point.x}
              cy={to.point.y}
              r={7}
              fill="#c0392b"
              style={{ cursor: 'crosshair' }}
              onPointerDown={(e) => {
                e.stopPropagation();
                useConnectStore.getState().startReanchor(edge.id, 'to', from.point);
                try {
                  (e.target as Element).setPointerCapture?.(e.pointerId);
                } catch {
                  /* 捕获失败不影响重锚 */
                }
              }}
            />
          )}
        </>
      )}
      {/* ===== 选中后的控制点与端点手柄 ===== */}
      {selected && !isAi && (
        <>
          {/* 两端点手柄：按住可自由拖到任意点，或磁吸到块四边连接桩 */}
          {!from.orphan && (
            <circle
              className="edge-endpoint"
              data-edge-end="from"
              cx={from.point.x}
              cy={from.point.y}
              r={9 / zoom}
              fill="transparent"
              stroke="var(--selected)"
              strokeWidth={1.5 / zoom}
              style={{ cursor: 'grab' }}
              onPointerDown={(e) => {
                e.stopPropagation();
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                useConnectStore.getState().startReanchor(edge.id, 'from', to.point, movable);
              }}
            />
          )}
          {!to.orphan && (
            <circle
              className="edge-endpoint"
              data-edge-end="to"
              cx={to.point.x}
              cy={to.point.y}
              r={9 / zoom}
              fill="transparent"
              stroke="var(--selected)"
              strokeWidth={1.5 / zoom}
              style={{ cursor: 'grab' }}
              onPointerDown={(e) => {
                e.stopPropagation();
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                useConnectStore.getState().startReanchor(edge.id, 'to', from.point, movable);
              }}
            />
          )}
          {curved && actions && (
            <path className="edge-add-point"
              transform={`translate(${actions.add.x},${actions.add.y}) scale(${1 / zoom})`}
              d="M0 -9 L9 0 L0 9 L-9 0 Z" fill="#fff" stroke={strokeColor} strokeWidth={2}
              style={{ cursor: 'copy' }} onPointerDown={e => {
                if (e.button !== 0) return;
                e.stopPropagation();
                addPoint();
              }}>
              <title>插入节点</title>
            </path>
          )}
          {/* 每个控制点：拖动调整、双击删除 */}
          {points.map((p, i) => (
            <circle
              key={i}
              className="edge-point"
              cx={p.x}
              cy={p.y}
              r={7}
              fill="#fff"
              stroke={strokeColor}
              strokeWidth={2.5}
              style={{ cursor: 'grab' }}
              onPointerDown={e => {
                if (e.button !== 0) return;
                e.stopPropagation();
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                setDrag({ index: i, start: { x: e.clientX, y: e.clientY }, points });
              }}
              onPointerMove={e => {
                if (!drag || drag.index !== i) return;
                const next = [...points];
                const orig = edge.points![i];
                next[i] = {
                  x: orig.x + (e.clientX - drag.start.x) / zoom,
                  y: orig.y + (e.clientY - drag.start.y) / zoom,
                };
                setDrag({ ...drag, points: next });
              }}
              onPointerUp={() => {
                if (drag && drag.points !== edge.points) onUpdatePoints(drag.points);
                setDrag(null);
              }}
              onLostPointerCapture={() => setDrag(null)}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onUpdatePoints(points.filter((_, j) => j !== i));
              }}
            />
          ))}
        </>
      )}
    </g>
  );
}

// 按屏幕像素计算，避让已存在的节点与端点。删除与加点分居曲线两侧。
function actionPositions(mid: Vec2, points: Vec2[], segment: number, zoom: number) {
  const a = points[segment], b = points[segment + 1];
  const theta = Math.atan2(b.y - a.y, b.x - a.x);
  const occupied = [...points, mid];
  const place = (base: Vec2, angle: number) => {
    for (let radius = 32; ; radius += 28) {
      for (const turn of [0, .5, -.5, 1, -1, Math.PI]) {
        const p = { x: base.x + Math.cos(angle + turn) * radius / zoom,
          y: base.y + Math.sin(angle + turn) * radius / zoom };
        if (occupied.every(q => Math.hypot(q.x - p.x, q.y - p.y) > 16 + 10 / zoom)) {
          occupied.push(p);
          return p;
        }
      }
    }
  };
  const add = place(mid, theta + Math.PI / 2);
  const del = place({ x: mid.x * .45 + b.x * .55, y: mid.y * .45 + b.y * .55 }, theta - Math.PI / 2);
  return { add, del };
}

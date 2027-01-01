import {KnowledgeLinks} from '../knowledge/Knowledge';
import { CanvasMark, MarkPreview } from './CanvasMark';
import { onAiLayer } from '../store/types';
import type { Bounds, MarkShape } from '../store/types';
import { GroupFrame } from './GroupFrame';
import { memberCount } from '../store/groups';
import { useCanvasStore } from '../store/canvasStore';
import { TextBlock } from '../blocks/TextBlock';
import { AssetBlock } from '../blocks/AssetBlock';
import { AiSourceBlock } from '../blocks/AiSourceBlock';
import { BookBlock } from '../blocks/BookBlock';
import { QuoteBlock } from '../blocks/QuoteBlock';
import { EdgeLayer, SourceLinks } from '../edges/EdgeLayer';
import { AnchorDebugOverlay } from '../anchors/AnchorDebugOverlay';
import { LogicIconChip } from './LogicIconChip';

// 缩小时逐级抽稀，保持圆点锚定在同一组世界坐标上。
export function CanvasDots(){
  const {x,y,zoom}=useCanvasStore(s=>s.viewport);
  const step=zoom*2**Math.max(0,Math.ceil(Math.log2(.55/zoom)));
  const w=64*step,h=46*step;
  return <div className="canvas-dots" aria-hidden="true" style={{
    backgroundSize:`${w}px ${h}px`,
    backgroundPosition:`${x-w/2}px ${y-h/2}px`,
    ['--radius' as string]:`${Math.min(3,2.25*Math.sqrt(step))}px`,
  }}/>;
}

/**
 * 世界层：统一 transform: translate(pan) scale(zoom)。
 * 内容层（DOM）+ 连线层（SVG）共享世界坐标系。
 */
export function CanvasWorld({preview}: {preview?: {box: Bounds; shape: MarkShape}}) {
  const viewport = useCanvasStore((s) => s.viewport);
  const groups = useCanvasStore(s => s.groups);
  const multi = useCanvasStore(s => s.selection.type === 'block' && memberCount(s.selection) > 1);
  const blocks = useCanvasStore((s) => s.blocks);
  const icons = useCanvasStore((s) => s.icons);
  const layers = useCanvasStore((s) => s.layers);
  return (
    <div
      className={multi ? 'canvas-world is-multi' : 'canvas-world'}
      style={{
        transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
      }}
    >
      {layers.mine && groups.map(g => <GroupFrame key={g.id} group={g} zoom={viewport.zoom} />)}
      {layers.mine && <KnowledgeLinks/>}
      {layers.mine && layers.ai && <SourceLinks />}
      {/* 内容层（按两层开关过滤：ai-source 属 AI 辅助层，其余属我的思考层） */}
      <div className="layer-content">
        {blocks
          .filter((b) => (onAiLayer(b) ? layers.ai : layers.mine))
          .map((b) =>
            b.kind === 'text' ? (
              <TextBlock key={b.id} block={b} scale={viewport.zoom} />
            ) : b.kind === 'ai-source' ? (
              <AiSourceBlock key={b.id} block={b} scale={viewport.zoom} />
            ) : b.kind === 'book' ? (
              <BookBlock key={b.id} block={b} scale={viewport.zoom} />
            ) : b.kind === 'quote' ? (
              <QuoteBlock key={b.id} block={b} scale={viewport.zoom} />
            ) : (
              <AssetBlock key={b.id} block={b} scale={viewport.zoom} />
            ),
          )}
        {/* 逻辑图标（我的思考层） */}
        {layers.mine &&
          icons.map((ic) => ic.mark ? <CanvasMark key={ic.id} icon={ic} scale={viewport.zoom} /> : <LogicIconChip key={ic.id} icon={ic} scale={viewport.zoom} />)}
      </div>
      {/* 连线层（置于内容层之上：视觉不挡文字，命中区/红点/label 可交互） */}
      <EdgeLayer />
      {preview && <MarkPreview {...preview} />}
      {/* 锚点调试 */}
      <div className="layer-content">
        <AnchorDebugOverlay />
      </div>
    </div>
  );
}

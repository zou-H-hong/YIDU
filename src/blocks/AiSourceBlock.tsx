import { useEffect, useRef, useState } from 'react';
import { currentService,loadSettings,onSettingsChange } from '../ai/services';
import { useCanvasStore } from '../store/canvasStore';
import type { AiSourceBlockData, Vec2 } from '../store/types';
import { BlockToolbar } from './BlockToolbar';
import { BlockPorts } from './BlockPorts';

interface Props {
  block: AiSourceBlockData;
  scale: number;
}

const DRAG_THRESHOLD = 4;

const STATUS_TEXT: Record<AiSourceBlockData['status'], string> = {
  ready: '已入库',
  indexing: '索引中…',
  error: '索引失败',
};

/**
 * AI 数据源块：拖入的文档已向量化入库。
 * 双击重建索引；可作为 AI 连线的目标。
 */
export function AiSourceBlock({ block, scale }: Props) {
  const readModel=()=>currentService(loadSettings(),'embedding')?.embedModel;
  const [model,setModel]=useState(readModel);
  useEffect(()=>onSettingsChange(()=>setModel(readModel())),[]);
  const status=!model?'本地关键词':block.indexModel===model?model:'关键词 · 双击建向量';
  const updateBlock = useCanvasStore((s) => s.updateBlock);
  const reindexAiSource = useCanvasStore((s) => s.reindexAiSource);
  const selection = useCanvasStore((s) => s.selection);
  const setSelection = useCanvasStore((s) => s.setSelection);
  const isSelected = selection.type === 'block' && selection.blockIds.includes(block.id);

  const dragRef = useRef<{
    start: Vec2;
    moved: boolean;
    targets: Array<{ id: string; pos: Vec2 }>;
    startW: number;
  } | null>(null);

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const t = e.target as HTMLElement;
    if (t.closest('.block-toolbar, .resize-handle, .block-port')) return;
    e.preventDefault();
    const st = useCanvasStore.getState();
    let ids: string[];
    if (isSelected && selection.type === 'block') {
      ids = selection.blockIds;
    } else {
      ids = e.shiftKey && selection.type === 'block' ? [...selection.blockIds, block.id] : [block.id];
      setSelection({ type: 'block', blockIds: ids });
    }
    dragRef.current = {
      start: { x: e.clientX, y: e.clientY },
      moved: false,
      targets: ids.map((id) => ({ id, pos: { ...st.getBlock(id)!.pos } })),
      startW: block.size.w as number,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onDragMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.start.x;
    const dy = e.clientY - d.start.y;
    if (!d.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    d.moved = true;
    for (const t of d.targets) {
      updateBlock(t.id, { pos: { x: t.pos.x + dx / scale, y: t.pos.y + dy / scale } });
    }
  };

  return (
    <div
      className={`asset-block asset-ai-source${isSelected ? ' is-selected' : ''}`}
      style={{ left: block.pos.x, top: block.pos.y, width: block.size.w, height: block.size.h }}
      onPointerDown={onPointerDown}
      onPointerMove={onDragMove}
      onPointerUp={() => (dragRef.current = null)}
      onDoubleClick={() => void reindexAiSource(block.id)}
      data-block-id={block.id}
      data-ai-source="1"
    >
      <div className="file-card">
        <span className="file-icon">🧠</span>
        <div className="ai-source-info">
          <span className="file-name" title={block.fileName}>
            {block.fileName}
          </span>
          <span className={`ai-source-status is-${block.status}`}>
            {block.status==='ready'?status:STATUS_TEXT[block.status]}
            {block.status === 'ready' ? ` · ${block.chunkCount} 片段` : ''}
            {block.status === 'error' && block.errorText ? `：${block.errorText}` : ''}
          </span>
        </div>
      </div>
      {isSelected && <BlockToolbar blockId={block.id} fill={block.style?.fill} scale={scale} />}
      <BlockPorts blockId={block.id} />
    </div>
  );
}

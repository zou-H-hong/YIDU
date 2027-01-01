import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import type { FileBlockData, ImageBlockData, Vec2, VideoBlockData } from '../store/types';
import { assetStore } from '../assets/assetStore';
import { BlockToolbar } from './BlockToolbar';
import { BlockPorts } from './BlockPorts';

type AssetBlockData = ImageBlockData | VideoBlockData | FileBlockData;

interface Props {
  block: AssetBlockData;
  scale: number;
}

const DRAG_THRESHOLD = 4;

const FILE_ICONS: Record<string, string> = {
  pdf: '📄',
  doc: '📝',
  sheet: '📊',
  slide: '📽',
  zip: '🗜',
  text: '📃',
  other: '📎',
};

/**
 * 资产块（图片/视频/文档）：
 * - 单击选中（可框选/多选拖动），拖动移动，右缘调宽
 * - 双击文件块：下载/预览；图片视频直接内嵌显示
 */
export function AssetBlock({ block, scale }: Props) {
  const updateBlock = useCanvasStore((s) => s.updateBlock);
  const selection = useCanvasStore((s) => s.selection);
  const setSelection = useCanvasStore((s) => s.setSelection);
  const isSelected = selection.type === 'block' && selection.blockIds.includes(block.id);

  useSyncExternalStore(assetStore.subscribe, assetStore.getVersion);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    setUrl(assetStore.url(block.assetRef.path));
  }, [block.assetRef.path]);

  const dragRef = useRef<{
    mode: 'move' | 'resize';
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
      mode: 'move',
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
    if (d.mode === 'move') {
      for (const t of d.targets) {
        updateBlock(t.id, { pos: { x: t.pos.x + dx / scale, y: t.pos.y + dy / scale } });
      }
    } else {
      updateBlock(block.id, { size: { ...block.size, w: Math.max(120, d.startW + dx / scale) } });
    }
  };

  const onDragUp = () => {
    dragRef.current = null;
  };

  const onResizeDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      mode: 'resize',
      start: { x: e.clientX, y: e.clientY },
      moved: false,
      targets: [],
      startW: block.size.w as number,
    };
    setSelection({ type: 'block', blockIds: [block.id] });
  };

  const onDblClick = () => {
    if (block.kind === 'file') {
      // 下载副本（浏览器无法直接唤起系统程序）
      const blob = assetStore.get(block.assetRef.path);
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = block.fileName;
      a.click();
      URL.revokeObjectURL(a.href);
    }
  };

  const cls = `asset-block asset-${block.kind}${isSelected ? ' is-selected' : ''}${block.style?.fill ? ' has-fill' : ''}`;

  return (
    <div
      className={cls}
      style={{
        left: block.pos.x,
        top: block.pos.y,
        width: block.size.w,
        height: typeof block.size.h === 'number' ? block.size.h : undefined,
        background: block.style?.fill ?? 'transparent',
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onDragMove}
      onPointerUp={onDragUp}
      onDoubleClick={onDblClick}
      data-block-id={block.id}
      data-asset-path={block.assetRef.path}
    >
      {block.kind === 'image' && (url ? <img src={url} alt={block.alt ?? ''} draggable={false} /> : <div className="asset-missing">图片缺失</div>)}
      {block.kind === 'video' && (url ? <video src={url} controls draggable={false} /> : <div className="asset-missing">视频缺失</div>)}
      {block.kind === 'file' && (
        <div className="file-card">
          <span className="file-icon">{FILE_ICONS[block.iconKind] ?? '📎'}</span>
          <span className="file-name" title={block.fileName}>
            {block.fileName}
          </span>
        </div>
      )}
      {isSelected && <BlockToolbar blockId={block.id} fill={block.style?.fill} scale={scale} />}
      <BlockPorts blockId={block.id} />
      <div className="block-resize resize-e resize-handle" title="拖动调宽" onPointerDown={onResizeDown} onPointerMove={onDragMove} onPointerUp={onDragUp} />
    </div>
  );
}

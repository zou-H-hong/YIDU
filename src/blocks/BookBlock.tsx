import {downloadWeb,usePreview} from '../reader/webPreview';
import { bookColor, formatColors, shortTitle } from '../reader/documents';
import { useRef } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import type { BookBlockData, Vec2 } from '../store/types';
import { useReaderStore } from '../reader/readerStore';
import { BlockToolbar } from './BlockToolbar';
import { BlockPorts } from './BlockPorts';

interface Props {
  block: BookBlockData;
  scale: number;
}

const DRAG_THRESHOLD = 4;

/**
 * 书块：拖入 .epub/.txt 生成。双击打开侧边阅读面板。
 * 拖动/调宽/删除同其他块。
 */
export function BookBlock({ block, scale }: Props) {
  const updateBlock = useCanvasStore((s) => s.updateBlock);
  const selection = useCanvasStore((s) => s.selection);
  const setSelection = useCanvasStore((s) => s.setSelection);
  const openBook = useReaderStore((s) => s.openBook);
  const isOpen = useReaderStore((s) => s.openBookId === block.id);
  const isSelected = selection.type === 'block' && selection.blockIds.includes(block.id);

  const preview=usePreview(s=>s.jobs.get(block.id));
  const link=block.web?.linkOnly;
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
      updateBlock(block.id, { size: { ...block.size, w: Math.max(150, d.startW + dx / scale) } });
    }
  };

  return (
    <div
      className={`asset-block asset-book${isSelected ? ' is-selected' : ''}${isOpen ? ' is-open' : ''}`}
      style={{ left: block.pos.x, top: block.pos.y, width: block.size.w, ['--format' as string]: formatColors[block.format], ['--book' as string]: bookColor(block) }}
      onPointerDown={onPointerDown}
      onPointerMove={onDragMove}
      onPointerUp={() => (dragRef.current = null)}
      onDoubleClick={() => openBook(block.id)}
      data-block-id={block.id}
      data-book-block="1"
    >
      <div className="book-cover" title={block.fileName}>
        <span className="doc-sheet">{block.format.toUpperCase()}</span>
        <div className="book-caption">
          <strong>{shortTitle(block.fileName)}</strong>
          <span className="file-name">{block.fileName}</span>
          <small><i />{link?'双击查看':block.annotations.length ? `${block.annotations.length} 条标注` : '双击阅读'}</small>
        </div>
      </div>
      {link&&<button className="web-badge" aria-label="重试下载网页" disabled={!!preview}
        title={preview?'正在保存网页':'仅保存网址 · 点击重试下载'} onPointerDown={e=>e.stopPropagation()}
        onClick={()=>void downloadWeb(block)}>{preview?'…':'!'}</button>}
      {!!block.web?.missed&&!link&&<span className="web-badge" title={block.web.missed+' 张图片未保存'}>!</span>}
      {isSelected && <BlockToolbar blockId={block.id} fill={block.style?.fill} scale={scale} />}
      <BlockPorts blockId={block.id} />
      <div
        className="block-resize resize-e resize-handle"
        title="拖动调宽"
        onPointerDown={(e) => {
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
        }}
        onPointerMove={onDragMove}
        onPointerUp={() => (dragRef.current = null)}
      />
    </div>
  );
}

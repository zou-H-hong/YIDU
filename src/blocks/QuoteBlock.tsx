import { bookColor } from '../reader/documents';
import { useRef } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import type { QuoteBlockData, Vec2 } from '../store/types';
import { useReaderStore } from '../reader/readerStore';
import { BlockToolbar } from './BlockToolbar';
import { BlockPorts } from './BlockPorts';

interface Props {
  block: QuoteBlockData;
  scale: number;
}

const DRAG_THRESHOLD = 4;

/**
 * 引文卡：书内划线/高亮即时生成的引文便签。
 * - 引文正文（手写体，可划词连线——预留，同文字块交互）
 * - 来源脚注：书名 · 章节 · 页码
 * - 「📖 回到书」→ 打开阅读面板并跳到标注处
 */
export function QuoteBlock({ block, scale }: Props) {
  const updateBlock = useCanvasStore((s) => s.updateBlock);
  const selection = useCanvasStore((s) => s.selection);
  const setSelection = useCanvasStore((s) => s.setSelection);
  const jumpToAnnotation = useReaderStore((s) => s.jumpToAnnotation);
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
    if (t.closest('.block-toolbar, .resize-handle, .quote-jump, .block-port')) return;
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

  const book = useCanvasStore(s => s.blocks.find(b => b.id === block.bookBlockId));
  const accent = book?.kind === 'book' ? bookColor(book) : bookColor({id:block.bookBlockId,accent:block.accent});
  const jumpBack = () => {
    jumpToAnnotation(block.annotationId,block.bookBlockId);
  };

  return (
    <div
      className={`asset-block asset-quote${isSelected ? ' is-selected' : ''}`}
      style={{ left: block.pos.x, top: block.pos.y, width: block.size.w, ['--book' as string]: accent }}
      onPointerDown={onPointerDown}
      onPointerMove={onDragMove}
      onPointerUp={() => (dragRef.current = null)}
      data-block-id={block.id}
      data-quote-block="1"
      data-book-src={block.bookBlockId}
    >
      <div className="quote-card" aria-label="引文卡">
        <div className="quote-text">{block.quote}</div>
        {block.note && <div className="quote-note">✎ {block.note}</div>}
        <div className="quote-foot">
          <span className="quote-source" title={block.source.chapterTitle ?? ''}>
            {block.source.bookName}
            {block.source.pageLabel ? ` · ${block.source.pageLabel}` : ''}
          </span>
          <button className="tool-btn quote-jump" title="回到书内标注处" aria-label="回到原文高亮" onClick={jumpBack}>
            <svg width="15" height="15" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinejoin="round" aria-hidden="true">
              <path d="M10 5Q6 2 2 4v12q4-2 8 1 4-3 8-1V4q-4-2-8 1v12"/>
            </svg>
          </button>
        </div>
      </div>
      {isSelected && <BlockToolbar blockId={block.id} fill={block.style?.fill} scale={scale} />}
      <BlockPorts blockId={block.id} />
    </div>
  );
}

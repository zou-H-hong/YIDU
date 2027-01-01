import {cardPaint,PaperMode} from './cardPaint';
import {DiagramView} from '../ai/DiagramView';
import {AnswerHeader} from '../ai/AnswerHeader';
import { FONT_STACKS } from '../fonts';
import { caretScroll } from '../canvas/coords';
import { useEscape } from '../canvas/escape';
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { EditorState } from '@tiptap/pm/state';
import { EditorContent, useEditor } from '@tiptap/react';
import { useCanvasStore } from '../store/canvasStore';
import type { TextBlockData, Vec2 } from '../store/types';
import { baseExtensions } from '../editor/createEditor';
import { registerEditor, unregisterEditor } from '../editor/editorRegistry';
import { anchorRegistry } from '../anchors/AnchorRegistry';
import { useConnectStore } from '../edges/connectStore';
import { SelectionToolbar } from '../editor/SelectionToolbar';
import { BlockToolbar } from './BlockToolbar';
import { BlockPorts } from './BlockPorts';

interface Props {
  block: TextBlockData;
  scale: number;
}

const DRAG_THRESHOLD = 4; // px，低于此视为单击
const MIN_W = 120;
const MIN_H = 48;
const DEFAULT_FS = 17;

const handles = ['n', 'e', 's', 'w', 'ne', 'se', 'sw', 'nw'] as const;
type DragMode = 'move' | typeof handles[number];

export function TextBlock({ block, scale }: Props) {
  const updateBlock = useCanvasStore((s) => s.updateBlock);
  const selection = useCanvasStore((s) => s.selection);
  const setSelection = useCanvasStore((s) => s.setSelection);
  const editingBlockId = useCanvasStore((s) => s.editingBlockId);
  const setEditingBlock = useCanvasStore((s) => s.setEditingBlock);
  const connect = useConnectStore();
  const isEditing = editingBlockId === block.id;
  const isSelected =
    selection.type === 'block' && selection.blockIds.includes(block.id);

  const free = !!block.freeText;
  const mode=useContext(PaperMode);
  const [preview,setPreview]=useState<string>();
  const fill=preview??block.style?.fill;
  const ai=!!block.generation;
  const paint=useMemo(()=>cardPaint(mode,fill,ai),[mode,fill,ai]);
  const font = block.style?.font ?? 'kai';
  const fontSize = block.style?.fontSize ?? DEFAULT_FS;
  const contentRef = useRef<HTMLDivElement>(null);
  const [overflowing, setOverflowing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const entryPos = useRef<number | null>(null);
  const fixed = block.size.h !== 'auto';

  const dragRef = useRef<{
    mode: DragMode;
    startScreen: Vec2;
    moved: boolean;
    targets: Array<{ id: string; pos: Vec2 }>;
    origin: Vec2;
    originalStyle?: TextBlockData['style'];
    autoHeight: boolean;
    proportional: boolean;
    startW: number;
    startH: number;
    startFs: number;
  } | null>(null);

  useEscape(isSelected, 35, () => {
    const d = dragRef.current;
    if (!d) return false;
    dragRef.current = null;
    if (d.mode === 'move') {
      for (const t of d.targets) updateBlock(t.id, { pos: t.pos });
    } else {
      updateBlock(block.id, { pos: d.origin, size: { w: d.startW, h: d.autoHeight ? 'auto' : d.startH },
        style: d.originalStyle });
    }
  });

  const editor = useEditor({
    editable: false,
    extensions: baseExtensions(),
    content: block.doc,
    editorProps: {
      // ProseMirror 默认逐层滚动所有祖先。这里只在文字框内跟随光标。
      handleScrollToSelection(view) {
        const content = contentRef.current;
        if (!content || content.scrollHeight <= content.clientHeight) return true;
        const rect = content.getBoundingClientRect();
        const caret = view.coordsAtPos(view.state.selection.head);
        const zoom = useCanvasStore.getState().viewport.zoom;
        const delta = caretScroll(rect, caret, zoom);
        if (delta) content.scrollTop += delta;
        return true;
      },
    },
    onUpdate: ({ editor: e }) => {
      updateBlock(block.id, { doc: e.getJSON() });
      anchorRegistry.invalidateBlock(block.id);
    },
  });

  // 注册编辑器与锚点量测
  useEffect(() => {
    if (!editor) return;
    registerEditor(block.id, editor);
    const dom = editor.view.dom as HTMLElement;
    anchorRegistry.registerBlock(block.id, dom);

    const content = contentRef.current!;
    const ro = new ResizeObserver(() => {
      anchorRegistry.invalidateBlock(block.id);
      if (free) {
        const width = Math.ceil(content.getBoundingClientRect().width / useCanvasStore.getState().viewport.zoom);
        if (width > 0 && width !== useCanvasStore.getState().getBlock(block.id)?.size.w) {
          updateBlock(block.id, { size: { w: width, h: 'auto' } });
        }
      }
      setOverflowing(content.scrollHeight > content.clientHeight + 1);
    });
    ro.observe(content);
    ro.observe(dom);

    return () => {
      ro.disconnect();
      anchorRegistry.unregisterBlock(block.id);
      unregisterEditor(block.id);
    };
  }, [editor, block.id, free, updateBlock]);

  useLayoutEffect(() => {
    anchorRegistry.invalidateBlock(block.id);
  }, [font, fontSize, block.id]);

  // 空白自由文字没有可见边框，结束输入时不留下不可见的命中区域。
  const wasEditing = useRef(false);
  useEffect(() => {
    if (!editor) return;
    if (wasEditing.current && !isEditing && free && editor.isEmpty) {
      useCanvasStore.getState().discardEmptyText(block.id);
    }
    wasEditing.current = isEditing;
  }, [editor, block.id, isEditing, free]);

  // 外部 doc 变化（撤销/加载）同步
  const docRef = useRef(block.doc);
  useEffect(() => {
    if (editor && docRef.current !== block.doc) {
      docRef.current = block.doc;
      const current = JSON.stringify(editor.getJSON());
      if (current !== JSON.stringify(block.doc)) {
        // 外部历史还原后重置旧的文字撤销栈，避免重新编辑时回放已撤销的内容。
        editor.view.updateState(EditorState.create({
          doc:editor.schema.nodeFromJSON(block.doc),plugins:editor.state.plugins,
        }));
        anchorRegistry.invalidateBlock(block.id);
      }
    }
  }, [block.doc, editor, block.id]);

  // 选框时编辑器只读，保留 DOM 供连线命中和锚点测量。
  useLayoutEffect(() => {
    if (!editor) return;
    if (!isEditing && editor.isFocused) editor.view.dom.blur();
    editor.setEditable(isEditing, false);
    if (isEditing) {
      editor.commands.focus(entryPos.current ?? 'end', { scrollIntoView: false });
      entryPos.current = null;
    }
  }, [isEditing, editor]);

  const enterEdit = (e: React.MouseEvent) => {
    if (!editor || isEditing || connect.mode !== 'none' || e.shiftKey ||
        (e.target as HTMLElement).closest('.block-toolbar, .block-port, .block-resize, button, .is-space-down, .is-placing')) return;
    e.preventDefault();
    entryPos.current = editor.view.posAtCoords({ left: e.clientX, top: e.clientY })?.pos ?? null;
    setSelection({ type: 'block', blockIds: [block.id] });
    setEditingBlock(block.id);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (connect.mode !== 'none' || e.button !== 0 || isEditing) return;
    const t = e.target as HTMLElement;
    if (t.closest('.block-toolbar, .selection-toolbar, .block-port, button, .is-space-down, .is-placing')) return;
    if (t === contentRef.current && overflowing) return;
    e.preventDefault();
    const st = useCanvasStore.getState();

    // 选中集合（拖动时移动全部选中块）
    let ids: string[];
    if (isSelected && selection.type === 'block') {
      ids = selection.blockIds;
    } else {
      ids = e.shiftKey && selection.type === 'block' ? [...selection.blockIds, block.id] : [block.id];
      setSelection({ type: 'block', blockIds: ids });
    }

    dragRef.current = {
      mode: 'move',
      startScreen: { x: e.clientX, y: e.clientY },
      moved: false,
      targets: ids.map((id) => {
        const b = st.getBlock(id)!;
        return { id, pos: { ...b.pos } };
      }),
      origin: block.pos,
      autoHeight: !fixed,
      proportional: false,
      startW: block.size.w,
      startH: typeof block.size.h === 'number' ? block.size.h : 0,
      startFs: fontSize,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const onDragMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const rawDx = e.clientX - d.startScreen.x;
    const rawDy = e.clientY - d.startScreen.y;
    if (!d.moved && Math.hypot(rawDx, rawDy) < DRAG_THRESHOLD) return;
    d.moved = true;
    const dx = rawDx / scale;
    const dy = rawDy / scale;
    if (d.mode === 'move') {
      for (const t of d.targets) {
        updateBlock(t.id, { pos: { x: t.pos.x + dx, y: t.pos.y + dy } });
      }
      return;
    }

    const west = d.mode.includes('w');
    const north = d.mode.includes('n');
    const dw = west ? -dx : d.mode.includes('e') ? dx : 0;
    const dh = north ? -dy : d.mode.includes('s') ? dy : 0;
    let w = Math.max(MIN_W, d.startW + dw);
    let h = Math.max(MIN_H, d.startH + dh);
    let fs = d.startFs;
    if (d.proportional) {
      // 沿对角线投影，四个角都固定对角点。
      const ratio = Math.max(MIN_W / d.startW, MIN_H / d.startH,
        1 + (dw * d.startW + dh * d.startH) / (d.startW ** 2 + d.startH ** 2));
      w = d.startW * ratio;
      h = d.startH * ratio;
      fs = clampFs(d.startFs * ratio);
    }
    // 自动高度下纯横向拖角也应允许文字换行撑开框。
    const horizontalCorner = d.mode.length === 2 && !d.proportional && Math.abs(rawDy) < DRAG_THRESHOLD;
    const keepHeight = d.mode === 'e' || d.mode === 'w' || horizontalCorner;
    updateBlock(block.id, {
      pos: {
        x: d.origin.x + (west ? d.startW - w : 0),
        y: d.origin.y + (north && !keepHeight ? d.startH - h : 0),
      },
      size: { w, h: keepHeight ? (d.autoHeight ? 'auto' : d.startH) : h },
      ...(d.proportional && { style: { ...block.style, fontSize: fs } }),
    });
  };

  const onDragUp = (e: React.PointerEvent) => {
    const d = dragRef.current;
    dragRef.current = null;
    if (d?.mode === 'move' && !d.moved && !e.shiftKey && d.targets.length > 1) {
      setSelection({ type: 'block', blockIds: [block.id] });
    }
  };

  const startResize = (mode: DragMode) => (e: React.PointerEvent) => {
    if (e.button !== 0 || connect.mode !== 'none' || e.currentTarget.closest('.is-space-down, .is-placing')) return;
    e.preventDefault();
    e.stopPropagation();
    const frame = e.currentTarget.parentElement!;
    const rect = frame.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      mode, startScreen: { x: e.clientX, y: e.clientY }, moved: false, targets: [],
      originalStyle: block.style, origin: block.pos, autoHeight: !fixed, proportional: e.shiftKey && mode.length === 2,
      startW: block.size.w, startH: rect.height / scale, startFs: fontSize,
    };
    setEditingBlock(null);
    setSelection({ type: 'block', blockIds: [block.id] });
  };

  const fitHeight = () => {
    setExpanded(false);
    updateBlock(block.id, { size: { ...block.size, h: 'auto' } });
  };
  const toggleHeight = () => {
    if (fixed) {
      const natural = contentRef.current?.scrollHeight ?? 0;
      fitHeight();
      setExpanded(natural > Math.min(360, Math.max(180, innerHeight * .38)));
    } else setExpanded(!expanded);
  };

  return (
    <div
      className={`text-block${free?' free-text':''}${isSelected?' is-selected':''}${isEditing?' is-editing':''}`}
      style={{
        left: block.pos.x,
        top: block.pos.y,
        width: free ? 'max-content' : block.size.w,
        ['--block-font' as string]: FONT_STACKS[font],
        height: typeof block.size.h === 'number' ? block.size.h : undefined,
        ['--block-fill' as string]: paint.fill,
        ['--block-stroke' as string]: paint.stroke,
        ['--block-fs' as string]: `${fontSize}px`,
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onDragMove}
      onPointerUp={onDragUp}
      data-block-id={block.id}
      data-contrast={free?undefined:paint.dim?'dark':'light'}
      data-marginal={block.style?.marginal||undefined}
      data-ai-answer={block.generation ? '' : undefined}
      onDoubleClick={enterEdit}
      onPointerCancel={() => { dragRef.current = null; }}
      onLostPointerCapture={() => { dragRef.current = null; }}
    >
      {block.generation && <AnswerHeader generation={block.generation}/> }
      <div ref={contentRef} className={fixed ? 'text-content fixed-height'
        : free || expanded ? 'text-content' : 'text-content auto-height'}
        onScroll={() => anchorRegistry.invalidateBlock(block.id)}>
        <DiagramView value={block.generation?.diagram}/>
        <EditorContent editor={editor} />
      </div>
      {!free && (overflowing || (expanded && !fixed)) && (
        <button type="button" className={expanded && !fixed ? 'text-expand is-expanded' : 'text-expand'}
          title={expanded && !fixed ? '恢复框内滚动' : '展开全文'}
          onMouseDown={(e) => e.preventDefault()} onClick={toggleHeight}>
          {expanded && !fixed ? '收起' : '展开'}
        </button>
      )}
      {editor && isEditing && <SelectionToolbar editor={editor} blockId={block.id} />}
      {isSelected && !isEditing && (
        <BlockToolbar
          blockId={block.id}
          fill={block.style?.fill}
          previewFill={setPreview}
          ai={ai}
          freeText={free}
          font={font}
          scale={scale}
          fontSize={fontSize}
        />
      )}
      <BlockPorts blockId={block.id} />
      {!free && handles.map((side) => (
        <div key={side} className={`block-resize resize-${side}`}
          title={side.length === 2 ? '拖动调整宽高，按住 Shift 同比缩放字号'
            : side === 's' ? '拖动调高，双击恢复自动高度' : side === 'n' ? '拖动调高' : '拖动调宽'}
          onPointerDown={startResize(side)}
          onDoubleClick={side === 's' ? fitHeight : undefined}
        />
      ))}
    </div>
  );
}

function clampFs(v: number): number {
  return Math.round(Math.min(48, Math.max(12, v)));
}

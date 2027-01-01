import {capture} from '../knowledge/library';
import { useEscape } from '../canvas/escape';
import { useContext, useEffect, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { useCanvasStore } from '../store/canvasStore';
import { useConnectStore } from '../edges/connectStore';
import { newId } from '../utils/id';
import type { AnchorTarget, Vec2 } from '../store/types';
import type { DecorationAttrs, DecorationKind, DecorationStyle } from './extensions/DecorationMark';
import { excerptDraft, OpenBranch } from '../ai/branch';
import {hold} from '../ai/holding';
import {area} from '../canvas/CanvasNavigation';

interface Props {
  editor: Editor;
  blockId: string;
}

const FONT_SIZES = [12, 14, 16, 17, 18, 20, 24, 28, 32, 40, 48];
const TEXT_COLORS = ['#2b2620', '#c0392b', '#2980b9', '#27ae60', '#8e44ad', '#d35400', '#7f8c8d'];
const HL_COLORS = ['#f3ddad', '#fff3b0', '#ffd6e0', '#d4f0d4', '#cfe3ff', '#f0e0ff'];
const DEC_COLORS = ['#c0392b', '#2b2620', '#2980b9', '#27ae60', '#d35400', '#8e44ad'];
const DEC_KINDS: Array<{ kind: DecorationKind; label: string }> = [
  { kind: 'underline', label: '下划线' },
  { kind: 'overline', label: '上划线' },
  { kind: 'strike', label: '删除线' },
];
const DEC_STYLES: Array<{ style: DecorationStyle; label: string }> = [
  { style: 'solid', label: '实线' },
  { style: 'wavy', label: '波浪' },
  { style: 'dashed', label: '虚线' },
];
const DEC_THICKNESS: Array<{ px: number; label: string }> = [
  { px: 1, label: '细' },
  { px: 2, label: '中' },
  { px: 3, label: '粗' },
];
const SYMBOLS = ['※', '①', '②', '③', '〔注〕', '〔按〕', '†', '‡'];

type Popover = 'none' | 'color' | 'highlight' | 'decoration' | 'symbol';

/**
 * 文字选区浮动工具条：格式 + 属性（字号/颜色/高亮/划线） + 连线。
 * 屏幕坐标定位（getBoundingClientRect），不受 zoom 影响。
 */
export function SelectionToolbar({ editor, blockId }: Props) {
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [hasAnchor, setHasAnchor] = useState(false);
  const [popover, setPopover] = useState<Popover>('none');
  const openBranch=useContext(OpenBranch);
  useEscape(popover !== 'none', 20, () => setPopover('none'));
  useEscape(!!rect, 10, () => {
    editor.commands.setTextSelection(editor.state.selection.to);
    setRect(null);
  });
  const startConnect = useConnectStore((s) => s.startConnect);

  useEffect(() => {
    const update = () => {
      const { from, to } = editor.state.selection;
      if (from === to) {
        setRect(null);
        setPopover('none');
        return;
      }
      const domSel = window.getSelection();
      if (!domSel || domSel.rangeCount === 0) {
        setRect(null);
        return;
      }
      const r = domSel.getRangeAt(0).getBoundingClientRect();
      setRect(r);
      const marks = editor.state.selection.$from.marks();
      setHasAnchor(marks.some((m) => m.type.name === 'anchor'));
    };
    const hide = ({ event }: { event: FocusEvent }) => {
      if (event.relatedTarget instanceof Element && event.relatedTarget.closest('.selection-toolbar')) return;
      setRect(null);
      setPopover('none');
    };
    const content = editor.view.dom.closest('.text-content');
    content?.addEventListener('scroll', update);
    editor.on('selectionUpdate', update);
    editor.on('blur', hide);
    return () => {
      content?.removeEventListener('scroll', update);
      editor.off('selectionUpdate', update);
      editor.off('blur', hide);
    };
  }, [editor]);

  if (!rect) return null;

  const cmd = (fn: () => void) => (e: React.MouseEvent) => {
    e.preventDefault(); // 防止丢失选区
    fn();
    setPopover('none');
  };

  // 浮层切换：不能走 cmd（它会把刚打开的面板又关掉）
  const toggle = (p: Popover) => (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setPopover(popover === p ? 'none' : p);
  };

  // 工具条挂在 .text-block 内：换算为相对块顶角的局部坐标（除以 zoom）
  const zoom = useCanvasStore.getState().viewport.zoom;
  const blockEl = editor.view.dom.closest('.text-block') as HTMLElement | null;
  const blockRect = blockEl?.getBoundingClientRect();
  const localCx = blockRect ? (rect.x + rect.width / 2 - blockRect.left) / zoom : rect.x;
  const localTop = blockRect ? (rect.y - 10 - blockRect.top) / zoom : rect.y;

  const doConnect = () => {
    if (useConnectStore.getState().mode !== 'none') return;
    // 给选区打锚点 mark（已有则复用）
    const { from, to } = editor.state.selection;
    let existingId: string | undefined;
    editor.state.doc.nodesBetween(from, to, node => {
      existingId ??= node.marks.find(m => m.type.name === 'anchor')?.attrs.id;
    });
    const anchorId = existingId ?? newId();
    if (!existingId) editor.chain().focus().setAnchor(anchorId).run();
    // 选区中点作为连线起点预览
    const mid = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    const target: AnchorTarget = { type: 'text', blockId, anchorId };
    startConnect(target, worldPointFromScreen(mid), existingId ? undefined : () => {
      // 只移除本次新建的临时标记，保留选区和已有的其他标注。
      if (editor.isDestroyed) return;
      const { schema, doc, tr } = editor.state;
      const mark = schema.marks.anchor.create({ id: anchorId });
      editor.view.dispatch(tr.removeMark(0, doc.content.size, mark));
    });
    setPopover('none');
  };

  const setDec = (kind: DecorationKind, style: DecorationStyle, color: string, thickness = 2) => {
    const attrs: DecorationAttrs = { kind, style, color, thickness };
    editor.chain().focus().setDecoration(attrs).run();
    setPopover('none');
  };

  // 特殊标注符号：插到选区之后（无选区则插在光标处）
  const insertSymbol = (sym: string) => {
    const { to } = editor.state.selection;
    editor.chain().focus().insertContentAt(to, sym).run();
    setPopover('none');
  };

  const askSelection = (stash:boolean|'kb'=false) => {
    if(!openBranch||useConnectStore.getState().mode!=='none')return;
    const {from,to}=editor.state.selection;
    const text=editor.state.doc.textBetween(from,to,'\n');
    if(!text.trim())return;
    const st=useCanvasStore.getState();
    editor.commands.setTextSelection(to);
    window.getSelection()?.removeAllRanges();
    if(stash==='kb')capture([{id:blockId,excerpt:{from,to,text}}]);
    else if(stash)hold([{id:blockId,excerpt:{from,to,text}}]);
    else openBranch(excerptDraft(blockId,{from,to,text}));
    st.setEditingBlock(null);
    st.setSelection({type:'none'});
  };

  return (
    <div
      className="selection-toolbar"
      ref={el=>{
        if(!el||!blockRect)return;
        const view=area();
        el.style.maxWidth=(view.w+40)+'px';
        el.style.flexWrap='wrap';
        const half=el.offsetWidth/2;
        const center=Math.max(view.x-22+half,Math.min(rect.x+rect.width/2,view.x+view.w+22-half));
        el.style.left=(center-blockRect.left)/zoom+'px';
        if(rect.y<el.offsetHeight+12)el.style.top=(rect.bottom+el.offsetHeight+8-blockRect.top)/zoom+'px';
      }}
      style={{
        position: 'absolute',
        left: localCx,
        top: localTop,
        transform: `translate(-50%, -100%) scale(${1 / zoom})`,
        transformOrigin: '50% 100%',
      }}
      onMouseDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onMouseUp={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <button className="tool-btn" onMouseDown={cmd(() => editor.chain().focus().toggleBold().run())}>
        <b>B</b>
      </button>
      <button className="tool-btn" onMouseDown={cmd(() => editor.chain().focus().toggleItalic().run())}>
        <i>I</i>
      </button>
      <button className="tool-btn" onMouseDown={cmd(() => editor.chain().focus().toggleUnderline().run())}>
        <u>U</u>
      </button>
      <button className="tool-btn" onMouseDown={cmd(() => editor.chain().focus().toggleStrike().run())}>
        <s>S</s>
      </button>
      <button className="tool-btn" onMouseDown={cmd(() => editor.chain().focus().toggleHeading({ level: 2 }).run())}>
        H
      </button>
      <button className="tool-btn" onMouseDown={cmd(() => editor.chain().focus().toggleBulletList().run())}>
        ≡
      </button>
      <span className="toolbar-divider" />

      {/* 字号 */}
      <select
        className="tool-select"
        title="字号"
        value={currentFontSize(editor) ?? ''}
        onMouseDown={(e) => e.stopPropagation()}
        onChange={(e) => {
          const v = e.target.value;
          if (!v) return;
          editor.chain().focus().setFontSize(`${v}px`).run();
        }}
      >
        <option value="">字号</option>
        {FONT_SIZES.map((s) => (
          <option key={s} value={s}>
            {s}px
          </option>
        ))}
      </select>

      {/* 文字颜色 */}
      <button
        className={`tool-btn${popover === 'color' ? ' is-active' : ''}`}
        title="文字颜色"
        onMouseDown={toggle('color')}
      >
        <span style={{ color: '#c0392b' }}>A</span>
      </button>
      <button className="tool-btn circle-word" title="圈词" onMouseDown={cmd(()=>{
        if(editor.isActive('decoration',{kind:'circle'}))editor.chain().focus().unsetDecoration().run();
        else setDec('circle','solid','#b56440',1.5);
      })}>圈</button>
      {/* 高亮 */}
      <button
        className={`tool-btn${popover === 'highlight' ? ' is-active' : ''}`}
        title="高亮底色"
        onMouseDown={toggle('highlight')}
      >
        ▰
      </button>
      {/* 划线 */}
      <button
        className={`tool-btn${popover === 'decoration' ? ' is-active' : ''}`}
        title="划线（下/上/删除 × 实/波/虚 + 颜色）"
        onMouseDown={toggle('decoration')}
      >
        <span style={{ textDecoration: 'underline wavy #c0392b' }}>划</span>
      </button>
      {/* 特殊标注符号 */}
      <button
        className={`tool-btn${popover === 'symbol' ? ' is-active' : ''}`}
        title="特殊标注符号"
        onMouseDown={toggle('symbol')}
      >
        ※
      </button>

      <span className="toolbar-divider" />
      <button
        className={`tool-btn${hasAnchor ? ' is-active' : ''}`}
        onMouseDown={cmd(doConnect)}
        title="把选中词句连到别处"
      >
        连线
      </button>
      <button
        className="tool-btn"
        onMouseDown={cmd(askSelection)}
        title="用选中文字提问"
      >
        AI问
      </button>
      <button className="tool-btn" title="暂存选中文字" onMouseDown={cmd(()=>askSelection(true))}>暂存</button>
      <button className="tool-btn" title="收入知识库" onMouseDown={cmd(()=>askSelection('kb'))}>收录</button>

      {/* ---- 浮出面板 ---- */}
      {popover === 'color' && (
        <div className="tool-popover">
          {TEXT_COLORS.map((c) => (
            <button
              key={c}
              className="swatch"
              style={{ background: c }}
              title={c}
              onMouseDown={cmd(() => editor.chain().focus().setColor(c).run())}
            />
          ))}
          <button className="swatch swatch-none" title="默认色" onMouseDown={cmd(() => editor.chain().focus().unsetColor().run())}>
            ×
          </button>
        </div>
      )}
      {popover === 'highlight' && (
        <div className="tool-popover">
          {HL_COLORS.map((c) => (
            <button
              key={c}
              className="swatch"
              style={{ background: c }}
              title={c}
              onMouseDown={cmd(() => editor.chain().focus().setHighlight({ color: c }).run())}
            />
          ))}
          <button className="swatch swatch-none" title="清除高亮" onMouseDown={cmd(() => editor.chain().focus().unsetHighlight().run())}>
            ×
          </button>
        </div>
      )}
      {popover === 'decoration' && (
        <div className="tool-popover popover-decoration">
          <div className="dec-grid">
            {DEC_KINDS.map((k) =>
              DEC_STYLES.map((s) => (
                <button
                  key={`${k.kind}-${s.style}`}
                  className="tool-btn dec-cell"
                  onMouseDown={cmd(() =>
                    setDec(k.kind, s.style, '#c0392b', findDecorationAttrs(editor)?.thickness ?? 2),
                  )}
                  title={`${k.label}·${s.label}`}
                  style={{
                    textDecoration: `${k.kind === 'strike' ? 'line-through' : k.kind} ${s.style} #c0392b`,
                  }}
                >
                  {k.label[0]}
                </button>
              )),
            )}
          </div>
          <div className="dec-colors">
            <span className="dec-colors-label">粗细：</span>
            {DEC_THICKNESS.map((t) => (
              <button
                key={t.px}
                className="tool-btn"
                title={`线粗${t.label}`}
                onMouseDown={cmd(() => {
                  const attrs = findDecorationAttrs(editor) ?? { kind: 'underline' as const, style: 'solid' as const };
                  setDec(attrs.kind, attrs.style, '#c0392b', t.px);
                })}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="dec-colors">
            <span className="dec-colors-label">颜色：</span>
            {DEC_COLORS.map((c) => (
              <button
                key={c}
                className="swatch"
                style={{ background: c }}
                title={c}
                onMouseDown={cmd(() => {
                  // 沿选区扫描已有划线的 kind/style（inclusive:false 的 mark 在边界读不到，须扫全选区）
                  const attrs = findDecorationAttrs(editor) ?? { kind: 'underline' as const, style: 'solid' as const, thickness: 2 };
                  setDec(attrs.kind, attrs.style, c, attrs.thickness);
                })}
              />
            ))}
            <button
              className="swatch swatch-none"
              title="清除划线"
              onMouseDown={cmd(() => editor.chain().focus().unsetDecoration().run())}
            >
              ×
            </button>
          </div>
        </div>
      )}
      {popover === 'symbol' && (
        <div className="tool-popover">
          {SYMBOLS.map((s) => (
            <button
              key={s}
              className="tool-btn"
              title={`插入 ${s}`}
              onMouseDown={cmd(() => insertSymbol(s))}
            >
              {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function currentFontSize(editor: Editor): number | null {
  const attrs = editor.getAttributes('textStyle') as { fontSize?: string };
  const fs = attrs?.fontSize;
  if (!fs) return null;
  const n = parseInt(fs, 10);
  return Number.isFinite(n) ? n : null;
}

/** 沿选区扫描 decoration mark 的 attrs（选区边界上 $from.marks() 对 inclusive:false 的 mark 不可靠） */
function findDecorationAttrs(
  editor: Editor,
): { kind: DecorationKind; style: DecorationStyle; thickness: number } | null {
  const { from, to } = editor.state.selection;
  let found: { kind: DecorationKind; style: DecorationStyle; thickness: number } | null = null;
  editor.state.doc.nodesBetween(from, to, (node) => {
    if (found || !node.isText) return;
    const dec = node.marks.find((m) => m.type.name === 'decoration');
    if (dec) {
      found = {
        kind: dec.attrs.kind as DecorationKind,
        style: dec.attrs.style as DecorationStyle,
        thickness: (dec.attrs.thickness as number) ?? 2,
      };
    }
  });
  return found;
}

function worldPointFromScreen(p: Vec2): Vec2 {
  const vp = useCanvasStore.getState().viewport;
  // 世界层 transform 是相对视口的；浮层在屏幕坐标
  return { x: (p.x - vp.x) / vp.zoom, y: (p.y - vp.y) / vp.zoom };
}

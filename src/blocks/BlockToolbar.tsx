import {CardFill} from './CardFill';
import { defaultCanvasFont, saveCanvasFont, FONT_STACKS, FONTS, type FontId } from '../fonts';
import { useEscape } from '../canvas/escape';
import { memberCount } from '../store/groups';
import { useState } from 'react';
import type { BlockId } from '../store/types';
import { useCanvasStore } from '../store/canvasStore';

const COLORS: Array<{ name: string; fill: string | null }> = [
  { name: '透明', fill: 'transparent' },
  { name: '白', fill: '#ffffff' },
  { name: '黄', fill: '#fff3b0' },
  { name: '绿', fill: '#d4f0d4' },
  { name: '蓝', fill: '#cfe3ff' },
  { name: '粉', fill: '#ffd6e0' },
  { name: '灰', fill: '#e0e0e0' },
];

const FONT_SIZES = [12, 14, 16, 17, 18, 20, 24, 28, 32, 40, 48];

interface Props {
  blockId: BlockId;
  fill?: string;
  ai?:boolean;
  previewFill?:(color?:string)=>void;
  scale: number;
  /** 文字块专用（资产块不传则不显示字号） */
  fontSize?: number;
  freeText?: boolean;
  font?: FontId;
}

/** 选中块时的浮动工具条：底色 + 字号 + 删除 */
export function BlockToolbar({ blockId, fill, previewFill, ai, scale, fontSize, font, freeText }: Props) {
  const [preferred, setPreferred] = useState(defaultCanvasFont);
  const [openMenu, setOpenMenu] = useState<'fill' | null>(null);
  useEscape(!!openMenu, 20, () => setOpenMenu(null));
  const multi = useCanvasStore(s => s.selection.type === 'block' && memberCount(s.selection) > 1);
  const updateBlock = useCanvasStore((s) => s.updateBlock);
  const removeBlock = useCanvasStore((s) => s.removeBlock);

  if (multi) return null;
  const currentFill = fill ?? 'transparent';
  const setStyle = (patch: Record<string, unknown>) => {
    const b = useCanvasStore.getState().getBlock(blockId);
    updateBlock(blockId, { style: { ...(b?.style ?? {}), ...patch } as never });
  };

  const toggleMenu = (menu: 'fill') => (e: React.MouseEvent) => {
    e.stopPropagation();
    setOpenMenu((prev) => (prev === menu ? null : menu));
  };

  return (
    <div
      className="block-toolbar"
      style={{ transform: `scale(${1 / scale})`, transformOrigin: '0 100%' }}
      onMouseDown={(e) => {
        if (!(e.target as HTMLElement).closest('select')) e.preventDefault();
        e.stopPropagation();
      }}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {!freeText && <>
      {previewFill?<CardFill fill={fill} ai={ai} preview={previewFill} apply={color=>setStyle({fill:color,stroke:undefined})}/>:<>
      <button
        className={`tool-btn${openMenu === 'fill' ? ' is-active' : ''}`}
        title="底色"
        onClick={toggleMenu('fill')}
      >
        <span
          className={`fill-preview${currentFill === 'transparent' ? ' is-transparent' : ''}`}
          style={{ background: currentFill ?? 'var(--text-paper)' }}
        />
        底色
      </button>
      {openMenu === 'fill' && (
        <div className="tool-popover">
          {COLORS.map((c) => (
            <button
              key={c.name}
              className={`swatch${c.fill === 'transparent' ? ' swatch-transparent' : ''}${c.fill === currentFill ? ' is-active' : ''}`}
              title={c.name}
              style={{ background: c.fill ?? 'var(--text-paper)' }}
              onClick={(e) => {
                e.stopPropagation();
                setStyle({ fill: c.fill ?? undefined });
                setOpenMenu(null);
              }}
            />
          ))}
        </div>
      )}
      </>}
      <span className="toolbar-divider" />
      </>}
      {fontSize !== undefined && (
        <>
          <select
            className="tool-select"
            title="字号"
            value={fontSize}
            onChange={(e) => {
              e.stopPropagation();
              setStyle({ fontSize: Number(e.target.value) });
            }}
          >
            {!FONT_SIZES.includes(fontSize) && <option value={fontSize}>{fontSize}px</option>}
            {FONT_SIZES.map((s) => (
              <option key={s} value={s}>
                {s}px
              </option>
            ))}
          </select>
          {font && <>
            <select className="tool-select" title="字体" aria-label="字体" value={font}
              style={{ fontFamily: FONT_STACKS[font] }}
              onChange={e => setStyle({ font: e.target.value })}>
              {FONTS.map(f => <option key={f.value} value={f.value} style={{ fontFamily: f.stack }}>{f.label}</option>)}
            </select>
            <button className="tool-btn font-default" title="用此字体作为新文字和文字框的默认字体"
              disabled={preferred === font}
              onClick={() => { if (saveCanvasFont(font)) setPreferred(font); }}>
              {preferred === font ? '默认' : '设默认'}
            </button>
          </>}
          <span className="toolbar-divider" />
        </>
      )}
      <button
        className="tool-btn btn-delete"
        title="删除文字块"
        onClick={(e) => {
          e.stopPropagation();
          removeBlock(blockId);
        }}
      >
        ✕
      </button>
    </div>
  );
}

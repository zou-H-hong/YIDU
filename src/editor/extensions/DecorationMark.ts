import { Mark, mergeAttributes } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { Mark as PMMark } from '@tiptap/pm/model';

export type DecorationKind = 'circle' | 'underline' | 'overline' | 'strike';
export type DecorationStyle = 'solid' | 'wavy' | 'dashed';

export interface DecorationAttrs {
  kind: DecorationKind;
  style: DecorationStyle;
  color: string;
  /** 线粗 px（默认 2） */
  thickness?: number;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    decoration: {
      /** 设置划线（下划线/上划线/删除线 × 线型 + 颜色） */
      setDecoration: (attrs: DecorationAttrs) => ReturnType;
      unsetDecoration: () => ReturnType;
    };
  }
}

const DECORATION_MARK = 'decoration';

function styleToCss(style: DecorationStyle): string {
  switch (style) {
    case 'wavy':
      return 'wavy';
    case 'dashed':
      return 'dashed';
    default:
      return 'solid';
  }
}

function kindToLine(kind: DecorationKind): string {
  switch (kind) {
    case 'overline':
      return 'overline';
    case 'strike':
      return 'line-through';
    default:
      return 'underline';
  }
}

/**
 * 划线 mark：attrs { kind, style, color }。
 * 渲染为 text-decoration 的 line/style/color 组合，
 * 一个 mark 覆盖「各种划线和划线颜色」。
 * 同 attrs 自动合并（粘贴拆碎时由插件合并，仿 AnchorMark）。
 */
export const DecorationMark = Mark.create({
  name: DECORATION_MARK,
  inclusive: false,
  keepOnSplit: true,

  addAttributes() {
    return {
      kind: { default: 'underline', renderHTML: () => ({}) },
      style: { default: 'solid', renderHTML: () => ({}) },
      color: { default: '#c0392b', renderHTML: () => ({}) },
      thickness: { default: 2, renderHTML: () => ({}) },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'span[data-decoration]',
        getAttrs: (el) => {
          const html = el as HTMLElement;
          return {
            kind: html.getAttribute('data-decoration-kind') ?? 'underline',
            style: html.getAttribute('data-decoration-style') ?? 'solid',
            color: html.getAttribute('data-decoration-color') ?? '#c0392b',
            thickness: Number(html.getAttribute('data-decoration-thickness')) || 2,
          };
        },
      },
    ];
  },

  renderHTML({ HTMLAttributes, mark }) {
    const a = mark.attrs as unknown as DecorationAttrs;
    return [
      'span',
      mergeAttributes(HTMLAttributes, {
        'data-decoration': '1',
        'data-decoration-kind': a.kind,
        'data-decoration-style': a.style,
        'data-decoration-color': a.color,
        'data-decoration-thickness': String(a.thickness ?? 2),
        class: `decoration decoration-${a.kind} decoration-${a.style}`,
        style: a.kind==='circle'?'text-decoration:none':`text-decoration-line:${kindToLine(a.kind)};text-decoration-style:${styleToCss(
          a.style,
        )};text-decoration-color:${a.color};text-decoration-thickness:${a.thickness ?? 2}px;`,
      }),
      0,
    ];
  },

  addCommands() {
    return {
      setDecoration:
        (attrs: DecorationAttrs) =>
        ({ commands }) =>
          commands.setMark(this.name, attrs),
      unsetDecoration:
        () =>
        ({ commands }) =>
          commands.unsetMark(this.name),
    };
  },

  addProseMirrorPlugins() {
    // 相邻同 attrs 的 decoration mark 合并（粘贴会拆碎）
    return [
      new Plugin({
        key: new PluginKey('decorationMerge'),
        appendTransaction: (transactions, _oldState, newState) => {
          if (!transactions.some((tr) => tr.docChanged)) return null;
          const changes: Array<{ from: number; to: number; mark: PMMark }> = [];
          newState.doc.descendants((node, pos) => {
            if (!node.isText || !node.marks.length) return;
            const dec = node.marks.find((m) => m.type.name === DECORATION_MARK);
            if (!dec) return;
            const nextStart = pos + node.nodeSize;
            const parent = newState.doc.resolve(nextStart);
            const nextNode = parent.nodeAfter;
            if (!nextNode || !nextNode.isText) return;
            const nextDec = nextNode.marks.find((m) => m.type.name === DECORATION_MARK);
            if (!nextDec) return;
            const same =
              nextDec.attrs.kind === dec.attrs.kind &&
              nextDec.attrs.style === dec.attrs.style &&
              nextDec.attrs.color === dec.attrs.color &&
              (nextDec.attrs.thickness ?? 2) === (dec.attrs.thickness ?? 2);
            if (same && !nextNode.marks.some((m) => m.eq(dec))) {
              changes.push({ from: nextStart, to: nextStart + nextNode.nodeSize, mark: dec });
            }
          });
          if (!changes.length) return null;
          const tr = newState.tr;
          for (const c of changes) {
            tr.addMark(c.from, c.to, c.mark);
          }
          return tr;
        },
      }),
    ];
  },
});

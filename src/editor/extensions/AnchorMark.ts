import { Mark, mergeAttributes } from '@tiptap/core';
import { Plugin, PluginKey, Transaction } from '@tiptap/pm/state';
import type { Mark as PMMark } from '@tiptap/pm/model';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    anchor: {
      /** 给当前选区打上锚点 mark（已有则复用 id） */
      setAnchor: (id: string) => ReturnType;
      /** 移除选区/指定位置的锚点 mark */
      unsetAnchor: () => ReturnType;
    };
  }
}

/**
 * 词/句级锚点 mark：attrs.id 是锚点唯一身份。
 * 文本被编辑/换行/移动时 mark 随文本漂移 —— 持久锚定的根基。
 * 渲染为 span[data-anchor-id]，供 AnchorRegistry 量测几何。
 */
export const AnchorMark = Mark.create({
  name: 'anchor',
  inclusive: false, // 在锚点边缘输入文字时不要扩展锚点范围
  keepOnSplit: false,

  addAttributes() {
    return {
      id: { default: null },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'span[data-anchor-id]',
        getAttrs: (el) => ({
          id: (el as HTMLElement).getAttribute('data-anchor-id'),
        }),
      },
    ];
  },

  renderHTML({ HTMLAttributes, mark }) {
    return [
      'span',
      mergeAttributes(HTMLAttributes, {
        'data-anchor-id': mark.attrs.id,
        class: 'anchor-mark',
      }),
      0,
    ];
  },

  addCommands() {
    return {
      setAnchor:
        (id: string) =>
        ({ commands, tr, state }) => {
          const { from, to } = tr.selection ?? state.selection;
          if (from === to) return false;
          // 已有同 id mark 的区间不动，否则盖上
          return commands.setMark('anchor', { id });
        },
      unsetAnchor:
        () =>
        ({ commands }) =>
          commands.unsetMark('anchor'),
    };
  },

  /**
   * 规范化：粘贴/格式刷可能把同 id mark 拆成多段相邻碎片。
   * transaction 后合并相邻同 id anchor mark，保证一个锚点一个连续区间。
   */
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('anchorNormalize'),
        appendTransaction: (transactions, _oldState, newState) => {
          if (!transactions.some((t) => t.docChanged)) return null;
          let tr: Transaction | null = null;
          newState.doc.descendants((node, pos) => {
            if (!node.isText || !node.marks.length) return true;
            const anchorMarks = node.marks.filter((m: PMMark) => m.type.name === 'anchor');
            for (const m of anchorMarks) {
              const $pos = newState.doc.resolve(pos);
              const before = $pos.nodeBefore;
              if (before?.isText) {
                const beforeAnchor = before.marks.find(
                  (bm: PMMark) => bm.type.name === 'anchor' && bm.attrs.id === m.attrs.id,
                );
                if (beforeAnchor) {
                  // 相邻同 id 文本：去掉前面的边界（合并）
                  const from = pos - before.nodeSize;
                  tr = (tr ?? newState.tr).removeMark(from, pos, newState.schema.marks.anchor);
                  tr.addMark(from, pos + node.nodeSize, m);
                }
              }
            }
            return true;
          });
          return tr;
        },
      }),
    ];
  },
});

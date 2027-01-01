/**
 * 词/句级文本区间工具：
 * - 从鼠标落点取"词"区间（中文按字/词边界，英文按单词）
 * - quote+prefix/suffix 文本回找（hypothes.is 式恢复）
 */

export interface TextRange {
  node: Text;
  start: number;
  end: number;
}

/**
 * 取屏幕点下的词区间。中文用 Intl.Segmenter 分词，退化按字符。
 */
export function wordRangeAtPoint(x: number, y: number): TextRange | null {
  let node: Text | null = null;
  let offset = 0;

  // 标准 API 优先
  const anyDoc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  if (anyDoc.caretPositionFromPoint) {
    const pos = anyDoc.caretPositionFromPoint(x, y);
    if (pos && pos.offsetNode.nodeType === Node.TEXT_NODE) {
      node = pos.offsetNode as Text;
      offset = pos.offset;
    }
  } else if (anyDoc.caretRangeFromPoint) {
    const range = anyDoc.caretRangeFromPoint(x, y);
    if (range && range.startContainer.nodeType === Node.TEXT_NODE) {
      node = range.startContainer as Text;
      offset = range.startOffset;
    }
  }
  if (!node) return null;

  const text = node.data;
  if (!text.trim()) return null;

  // 词边界切分
  try {
    const seg = (Intl as unknown as { Segmenter: new (l: string, o: { granularity: string }) => { segment: (t: string) => Iterable<{ index: number; segment: string }> } })
      .Segmenter;
    const segments = [...new seg('zh', { granularity: 'word' }).segment(text)];
    for (const s of segments) {
      if (!s.segment.trim()) continue;
      const from = s.index;
      const to = s.index + s.segment.length;
      if (offset >= from && offset <= to) {
        return { node, start: from, end: to };
      }
    }
  } catch {
    // Intl.Segmenter 不可用 → 退化为单字符
  }
  const start = Math.max(0, Math.min(offset, text.length - 1));
  return { node, start, end: start + 1 };
}

/** 把 DOM TextRange 换算为块 doc 内的位置不需要——直接用 Range 量测即可 */
export function rangeClientRects(r: { node: Text; start: number; end: number }): DOMRect[] {
  const range = document.createRange();
  range.setStart(r.node, r.start);
  range.setEnd(r.node, r.end);
  return [...range.getClientRects()];
}

/**
 * quote 回找：锚点 span 丢失后，在块纯文本里按 quote+prefix/suffix 恢复区间。
 * 返回恢复后的 DOM Range（用于重打 mark / 临时量测）。
 */
export function recoverRangeByText(
  root: HTMLElement,
  quote: string,
  prefix = '',
  suffix = '',
): Range | null {
  if (!quote) return null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  // 拼接全文并记录每个 text node 的起点
  const nodes: Text[] = [];
  const starts: number[] = [];
  let full = '';
  let n: Node | null;
  while ((n = walker.nextNode())) {
    const t = n as Text;
    nodes.push(t);
    starts.push(full.length);
    full += t.data;
  }

  let idx = -1;
  if (prefix || suffix) {
    const target = prefix + quote + suffix;
    idx = full.indexOf(target);
    if (idx >= 0) idx += prefix.length;
  }
  if (idx < 0) idx = full.indexOf(quote);
  if (idx < 0) return null;
  const endIdx = idx + quote.length;

  // 定位到具体 text node 与偏移
  const locate = (abs: number): { node: Text; offset: number } | null => {
    for (let i = nodes.length - 1; i >= 0; i--) {
      if (abs >= starts[i]) {
        return { node: nodes[i], offset: Math.min(abs - starts[i], nodes[i].data.length) };
      }
    }
    return null;
  };
  const s = locate(idx);
  const e = locate(endIdx);
  if (!s || !e) return null;

  const range = document.createRange();
  range.setStart(s.node, s.offset);
  range.setEnd(e.node, e.offset);
  return range;
}

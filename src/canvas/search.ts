export interface Hit { element: Element; start: number; end: number }

export function findMatches(input: string, targets: Iterable<Element>) {
  const query = input.trim();
  const hits: Hit[] = [];
  if (!query) return hits;
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  for (const element of targets) {
    const text = element.textContent ?? '';
    for (const match of text.matchAll(pattern)) {
      hits.push({element, start: match.index!, end: match.index! + match[0].length});
    }
  }
  return hits;
}

// 从文本偏移还原 DOM 范围，允许命中跨越加粗、颜色或锚点的词句。
export function hitRange(hit: Hit) {
  const doc = hit.element.ownerDocument;
  const walker = doc.createTreeWalker(hit.element, NodeFilter.SHOW_TEXT);
  const range = doc.createRange();
  let count = 0;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const next = count + (n.nodeValue?.length ?? 0);
    if (hit.start >= count && hit.start < next) range.setStart(n, hit.start - count);
    if (hit.end <= next) {
      range.setEnd(n, hit.end - count);
      return range;
    }
    count = next;
  }
}

import type { TextQuoteAnchor } from '../store/types';

/**
 * text-quote 锚定：exact + prefix/suffix 三级找回。
 * 1. 精确：prefix+exact+suffix 串唯一匹配
 * 2. 模糊：exact 串匹配（多处取前缀最相似）
 * 3. 失败：null（UI 标灰提示）
 */
export function findAnchor(text: string, anchor: TextQuoteAnchor): { start: number; end: number } | null {
  const { exact, prefix, suffix } = anchor;
  if (!exact) return null;

  // 1. 精确
  const full = `${prefix}${exact}${suffix}`;
  const i = text.indexOf(full);
  if (i >= 0) return { start: i + prefix.length, end: i + prefix.length + exact.length };

  // 2. 模糊：所有 exact 出现处，取前缀/后缀相似度最高者
  const candidates: Array<{ start: number; end: number; score: number }> = [];
  let from = 0;
  for (;;) {
    const j = text.indexOf(exact, from);
    if (j < 0) break;
    const before = text.slice(Math.max(0, j - prefix.length), j);
    const after = text.slice(j + exact.length, j + exact.length + suffix.length);
    // 尾部重合度
    let s = 0;
    for (let k = 1; k <= Math.min(before.length, prefix.length); k++) {
      if (before.slice(before.length - k) === prefix.slice(prefix.length - k)) s = k;
    }
    let e = 0;
    for (let k = 1; k <= Math.min(after.length, suffix.length); k++) {
      if (after.slice(0, k) === suffix.slice(0, k)) e = k;
    }
    candidates.push({ start: j, end: j + exact.length, score: s + e });
    from = j + 1;
    if (candidates.length > 50) break;
  }
  if (!candidates.length) return null;
  candidates.sort((a, b) => b.score - a.score);
  return { start: candidates[0].start, end: candidates[0].end };
}

/** 从全文按 range 生成锚定（取前后 30 字上下文） */
export function makeAnchor(text: string, start: number, end: number): TextQuoteAnchor {
  return {
    exact: text.slice(start, end),
    prefix: text.slice(Math.max(0, start - 30), start),
    suffix: text.slice(end, end + 30),
  };
}

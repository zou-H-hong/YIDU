/** TXT/MD/DOCX 书内导航：章节目录解析、书内搜索命中。纯函数，供 TxtRenderer 用。 */

export interface Chapter {
  title: string;
  offset: number;
  depth: number;
}

export interface SearchHit {
  start: number;
  end: number;
}

const MD_HEADING = /^(#{1,3})\s+(.+)$/;
const TXT_CHAPTER =
  /^(第[0-9零一二三四五六七八九十百千万]+[章节回卷篇].{0,20}|Chapter\s+\d+.{0,20}|CHAPTER\s+[IVXLCDM\d]+.{0,20})$/;

/** 提取章节标题（MD 井号标题 + 常见「第X章」式行），按出现顺序返回 */
export function extractChapters(text: string, limit=200): Chapter[] {
  const out: Chapter[] = [];
  let offset = 0;
  while(offset<text.length){
    const end=text.indexOf('\n',offset);
    const line=text.slice(offset,Math.min(offset+160,end<0?text.length:end));
    const trimmed = line.trim();
    if (trimmed && trimmed.length <= 100) {
      const md = MD_HEADING.exec(trimmed);
      if (md) out.push({ title: md[2].trim(), depth:md[1].length-1,offset });
      else if (TXT_CHAPTER.test(trimmed)) out.push({ title: trimmed, depth:/^第.+节/.test(trimmed)?1:0,offset });
    }
    if (out.length >= limit||end<0) break;
    offset=end+1;
  }
  return out;
}

/** 书内搜索：大小写不敏感，返回全部命中区间 */
export function findSearchHits(text: string, query: string): SearchHit[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const lower = text.toLowerCase();
  const hits: SearchHit[] = [];
  let from = 0;
  for (;;) {
    const i = lower.indexOf(q, from);
    if (i < 0) break;
    hits.push({ start: i, end: i + q.length });
    from = i + q.length;
    if (hits.length >= 500) break;
  }
  return hits;
}

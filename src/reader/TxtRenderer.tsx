import {capture} from '../knowledge/library';
import {excerptDraft,setDraftReply,useDraft} from '../ai/branch';
import {hold} from '../ai/holding';
import {fontStack,installFont} from './readerFonts';
import { useEscape } from '../canvas/escape';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { AnnotationLineStyle, BookAnnotation, BookBlockData } from '../store/types';
import {readingBlob} from './webPreview';
import { useCanvasStore } from '../store/canvasStore';
import { textPosition, useReaderStore } from './readerStore';
import {ProgressTrack} from './ReadingProgress';
import { BG_STYLES, type ReaderSettings } from './readerSettings';
import { createAnnotation, deleteAnnotation, txtPageLabel, type AnnotationStyle } from './annotate';
import { findAnchor } from './textAnchor';
import { extractChapters, findSearchHits } from './nav';

interface Props {
  onImage:(url:string)=>void;
  book: BookBlockData;
  settings: ReaderSettings;
}

const HL_COLORS = ['#f3ddad', '#ffd6e0', '#d4f0d4', '#cfe3ff', '#f0e0ff'];
const DEC_COLORS = ['#c0392b', '#2b2620', '#2980b9', '#27ae60'];
const LINE_STYLES: Array<{ style: AnnotationLineStyle; label: string }> = [
  { style: 'solid', label: '实线' },
  { style: 'wavy', label: '波浪' },
  { style: 'dashed', label: '虚线' },
  { style: 'double', label: '双线' },
];
const THICKNESS: Array<{ px: number; label: string }> = [
  { px: 1, label: '细' },
  { px: 2, label: '中' },
  { px: 3, label: '粗' },
];
const SYMBOLS = ['※', '①', '②', '③', '〔注〕', '〔按〕'];

type ToolbarState = { x: number; y: number; range: { start: number; end: number } } | null;
type ReaderPopover = 'none' | 'highlight' | 'underline' | 'symbol' | 'note';
type NavPopover = 'none' | 'toc' | 'search';

const layoutKey=(sc:HTMLElement)=>[sc.clientWidth,sc.clientHeight,sc.scrollWidth,sc.scrollHeight].join('/');

// 仅在离开正文查引用时取一次可见字符。排版变化后用原文偏移找回同一句。
function captureText(sc:HTMLElement){
  const bounds=sc.getBoundingClientRect();
  for(const fraction of [.35,.5,.2,.7]){
    const x=bounds.left+Math.min(60,sc.clientWidth*.14),y=bounds.top+sc.clientHeight*fraction;
    const caret=document.caretPositionFromPoint?.(x,y);
    const node=caret?.offsetNode;
    const el=node?.parentElement?.closest<HTMLElement>('[data-off]');
    if(!caret||!node||node.nodeType!==Node.TEXT_NODE||!el||!sc.contains(el))continue;
    const range=document.createRange();
    range.setStart(el,0);
    range.setEnd(node,caret.offset);
    return {offset:Number(el.dataset.off)+range.toString().length,layout:layoutKey(sc)};
  }
}

/**
 * TXT/MD/DOCX 渲染器（完整版）：
 * - 分栏/字体/字号/行距/底色
 * - 标注渲染（高亮/划线/符号/笔记），text-quote 锚定三级找回
 * - 划词浮出工具条：高亮/划线/笔记 → 即时生成画布引文卡
 * - 导航条：翻页、进度条+百分比、目录章节跳转、书内搜索
 * - 点标注标记 → 跳画布引文卡；jumpToAnnotation → 本页滚动+闪烁
 */
export function TxtRenderer({ book, settings, onImage }: Props) {
  const [outline,setOutline]=useState<ReturnType<typeof extractChapters>>([]);
  const [pictures,setPictures]=useState<Record<number,string[]>>({});
  useEffect(()=>installFont(document,settings.font),[settings.font]);
  const paged=settings.mode==='pages';
  const lastTurn=useRef(0);
  const [saved]=useState(()=>textPosition(book.position));
  const readRatio=useRef(saved?.ratio??0);
  const restore=useReaderStore(s=>s.restore);
  const [text, setText] = useState('');
  const passage=useReaderStore(s=>s.passage);
  const [windowStart,setWindowStart]=useState(saved?.start??0);
  const destination=useRef<number|null>(null);
  const windowSize=text.length>500000&&book.format!=='docx'&&book.format!=='web'?100000:Math.max(1,text.length);
  const windowEnd=Math.min(text.length,windowStart+windowSize);
  const [missing, setMissing] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [toolbar, setToolbar] = useState<ToolbarState>(null);
  const [popover, setPopover] = useState<ReaderPopover>('none');
  const [lineStyle, setLineStyle] = useState<AnnotationLineStyle>('wavy');
  const [thickness, setThickness] = useState(2);
  const [flashId, setFlashId] = useState<string | null>(null);
  // 导航：翻页/进度/目录/搜索
  const [progress, setProgress] = useState(0);
  const [navPop, setNavPop] = useState<NavPopover>('none');
  const [query, setQuery] = useState('');
  const [hitIdx, setHitIdx] = useState(0);
  const [noteDraft, setNoteDraft] = useState('');
  const bodyRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const jumpToAnnotationId = useReaderStore((s) => s.jumpToAnnotationId);
  const jumpToAnnotation = useReaderStore((s) => s.jumpToAnnotation);
  const annotationVersion = useReaderStore((s) => s.annotationVersion);
  const setSelection = useCanvasStore((s) => s.setSelection);
  const setViewport = useCanvasStore((s) => s.setViewport);

  // 载入书文本（docx 走 mammoth 转纯文本）
  useEffect(() => {
    let alive = true;
    setText('');
    setMissing(false);
    setErrorText(null);
    const blob = readingBlob(book);
    if (!blob) {
      setMissing(true);
      return;
    }
    const load =book.format==='web'?
      import('./webSnapshot').then(m=>m.readWeb(blob)).then(result=>{if(alive){setOutline(result.headings);setPictures(result.pictures)}return result.text}):
      book.format === 'docx'
        ? import('./docx').then((m) => m.readDocx(blob)).then(result=>{if(alive)setPictures(result.pictures);return result.text||' ' })
        : blob.text().then(t => t || ' ');
    void load
      .then((t) => {
        if (alive) {
          setWindowStart(start=>start<t.length?start:0);
          setText(t);
        }
      })
      .catch((e: Error) => {
        if (alive) setErrorText(e.message?.slice(0, 80) || '解析失败');
      });
    return () => {
      alive = false;
    };
  }, [book.assetRef.path, book.format]);

  // 标注区间解析（text-quote 三级找回）：标注 id → [start, end)
  const resolved = useMemo(() => {
    const map = new Map<string, { start: number; end: number; ann: BookAnnotation }>();
    if (!text) return map;
    for (const ann of book.annotations) {
      const r = findAnchor(text, ann.anchor);
      if (r) map.set(ann.id, { ...r, ann });
    }
    return map;
    // annotationVersion 变化时重算
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, book.annotations, annotationVersion]);

  // 章节目录 / 书内搜索命中
  const chapters = useMemo(() => outline.length?outline:extractChapters(text), [text,outline]);
  const headingOffsets=useMemo(()=>new Set(outline.map(h=>h.offset)),[outline]);
  const hits = useMemo(() => findSearchHits(text, query), [text, query]);

  useEscape(navPop !== 'none', 10, () => setNavPop('none'), 'reader');
  useEscape(!!toolbar, 10, () => {
    setToolbar(null);
    window.getSelection()?.removeAllRanges();
  }, 'reader');
  useEscape(popover !== 'none', 20, () => setPopover('none'), 'reader');

  // 翻页：PgUp/PgDn/←/→（输入框内不拦截）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.defaultPrevented || t.closest('input, textarea, select, .ProseMirror, .reader-zoom, [contenteditable=true]')) return;
      const dir = e.key === 'PageDown' || e.key === 'ArrowRight' ? 1 : e.key === 'PageUp' || e.key === 'ArrowLeft' ? -1 : 0;
      if (!dir) return;
      e.preventDefault();
      pageScroll(dir);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [paged,text,windowStart]);

  // 搜索命中高亮（CSS Custom Highlight API；不改 DOM 不动 data-off）
  useEffect(() => {
    const w = window as unknown as {
      CSS?: { highlights?: Map<string, unknown> };
      Highlight?: new (...ranges: Range[]) => unknown;
    };
    const store = w.CSS?.highlights;
    const HL = w.Highlight;
    if (!store || !HL) return;
    const clear = () => {
      store.delete('book-search');
      store.delete('book-search-cur');
    };
    if (!hits.length || !text) return clear();
    const root = bodyRef.current;
    if (!root) return clear();
    const els = Array.from(root.querySelectorAll<HTMLElement>('[data-off]'));
    const others: Range[] = [];
    const cur: Range[] = [];
    hits.forEach((h, i) => {
      for (const el of els) {
        const off = Number(el.dataset.off);
        const tn = el.firstChild;
        if (!tn || tn.nodeType !== 3) continue;
        const len = tn.textContent?.length ?? 0;
        const s = Math.max(h.start, off);
        const e = Math.min(h.end, off + len);
        if (e <= s) continue;
        const r = document.createRange();
        r.setStart(tn, s - off);
        r.setEnd(tn, e - off);
        (i === hitIdx ? cur : others).push(r);
      }
    });
    store.set('book-search', new HL(...others));
    store.set('book-search-cur', new HL(...cur));
    return clear;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hits, hitIdx, text,windowStart]);

  // 换书/换文时重置导航状态
  useEffect(() => {
    setNavPop('none');
    setQuery('');
    setHitIdx(0);
    setNoteDraft('');
    setProgress(0);
  }, [book.assetRef.path]);

  // 拖宽、收放排版条、字体或插图加载都会改变总页数。
  useLayoutEffect(() => {
    const sc=scrollRef.current, body=bodyRef.current;
    if (!text || !sc || !body) return;
    const reflow = (restore=true) => {
      const width=sc.clientWidth;
      if (!width) return;
      const ratio=readRatio.current;
      if (paged) {
        body.style.setProperty('--image-height',Math.max(1,body.clientHeight-24)+'px');
        // 最后一屏可能只剩一栏，补齐滚动范围，让每次翻页都对准整屏。
        const pages=Math.max(1,Math.ceil((body.scrollWidth-1)/width));
        sc.style.setProperty('--page-extent',pages*width+'px');
        if(restore) sc.scrollLeft=Math.round(ratio*(pages-1))*width;
      } else if(restore) {
        sc.scrollTop=ratio*(sc.scrollHeight-sc.clientHeight);
      }
      onScroll();
    };
    reflow(!jumpToAnnotationId&&!passage&&destination.current===null);
    let width=sc.clientWidth, height=sc.clientHeight;
    const observer=new ResizeObserver(()=>{
      if(width===sc.clientWidth && height===sc.clientHeight)return;
      width=sc.clientWidth;
      height=sc.clientHeight;
      reflow();
    });
    observer.observe(sc);
    const loaded=()=>reflow();
    body.addEventListener('load',loaded,true);
    document.fonts.addEventListener('loadingdone',loaded);
    return () => {
      observer.disconnect();
      body.removeEventListener('load',loaded,true);
      document.fonts.removeEventListener('loadingdone',loaded);
    };
  }, [text,paged,windowStart,settings.fontSize,settings.lineHeight,settings.columns,settings.font,settings.weight]);

  useLayoutEffect(()=>{
    const sc=scrollRef.current;
    if(!restore||!sc||!text)return;
    const target=textPosition(restore.position);
    const start=target&&target.start<text.length?target.start:0;
    if(start!==windowStart){setWindowStart(start);return}
    const ratio=target?.ratio??0;
    if(paged)sc.scrollTo({left:Math.round(ratio*(sc.scrollWidth/sc.clientWidth-1))*sc.clientWidth,behavior:'instant'});
    else sc.scrollTo({top:ratio*(sc.scrollHeight-sc.clientHeight),behavior:'instant'});
    const anchor=restore.textAnchor;
    if(anchor&&anchor.layout!==layoutKey(sc)&&anchor.offset>=windowStart&&anchor.offset<windowEnd)
      scrollToOffset(anchor.offset);
    CSS.highlights?.delete('reading-match');
    setFlashId(null);
    setNavPop('none');
    useReaderStore.setState({restore:null});
    onScroll();
  },[restore,text,windowStart]);

  // jumpToAnnotation：滚动到标注 + 闪烁
  useEffect(() => {
    if (!jumpToAnnotationId || !text) return;
    const at=resolved.get(jumpToAnnotationId)?.start;
    if(at!=null&&(at<windowStart||at>=windowEnd)){setWindowStart(Math.floor(at/windowSize)*windowSize);return}
    const el = bodyRef.current?.querySelector(`[data-ann-id="${jumpToAnnotationId}"]`);
    if (el) {
      reveal(el);
      setFlashId(jumpToAnnotationId);
      setTimeout(() => setFlashId(null), 1600);
    }
    jumpToAnnotation(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jumpToAnnotationId,text,windowStart]);

  const theme = BG_STYLES[settings.bg];

  // ---- 选区 → 字符偏移（按 data-off 属性累计） ----
  const selectionToOffsets = (): { start: number; end: number } | null => {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    const root = bodyRef.current;
    if (!root || !root.contains(range.commonAncestorContainer)) return null;
    const offsetOf = (node: Node, off: number): number => {
      let el: Node | null = node;
      while (el && el !== root && !(el instanceof HTMLElement && el.dataset.off !== undefined)) {
        el = el.parentNode;
      }
      if (!el || el === root) return -1;
      const base = Number((el as HTMLElement).dataset.off);
      // 文本节点内偏移
      return base + off;
    };
    const start = offsetOf(range.startContainer, range.startOffset);
    const end = offsetOf(range.endContainer, range.endOffset);
    if (start < 0 || end < 0 || start === end) return null;
    return { start: Math.min(start, end), end: Math.max(start, end) };
  };

  const onSelect = () => {
    const r = selectionToOffsets();
    if (!r) {
      setToolbar(null);
      setPopover('none');
      return;
    }
    const sel = window.getSelection();
    const rect = sel?.rangeCount ? sel.getRangeAt(0).getBoundingClientRect() : null;
    if (!rect) {
      setToolbar(null);
      setPopover('none');
      return;
    }
    const panelRect = bodyRef.current?.closest('.reader-body')?.getBoundingClientRect();
    setPopover('none');
    setToolbar({
      x: rect.left + rect.width / 2 - (panelRect?.left ?? 0),
      y: rect.top - (panelRect?.top ?? 0),
      range: r,
    });
  };

  const annotate = (type: BookAnnotation['type'], color: string, style?: AnnotationStyle) => {
    if (!toolbar) return;
    createAnnotation(book, text, toolbar.range, type, color, {
      chapterTitle: chapters.filter(ch=>ch.offset<=toolbar.range.start).at(-1)?.title??'',
      pageLabel: txtPageLabel(text, toolbar.range.start),
    }, style);
    setToolbar(null);
    setPopover('none');
    window.getSelection()?.removeAllRanges();
  };

  // 点标注标记 → 跳画布引文卡
  const onMarkClick = (ann: BookAnnotation) => {
    if (!ann.quoteBlockId) return;
    const st = useCanvasStore.getState();
    const target = st.getBlock(ann.quoteBlockId);
    if (!target) return;
    setSelection({ type: 'block', blockIds: [ann.quoteBlockId] });
    const vp = st.viewport;
    setViewport({
      x: -(target.pos.x + 135 - 800) * vp.zoom,
      y: -(target.pos.y + 60 - 400) * vp.zoom,
      zoom: vp.zoom,
    });
    setFlashId(ann.id);
    setTimeout(() => setFlashId(null), 1600);
  };

  // ---- 导航：进度/翻页/定位 ----
  const onScroll = () => {
    const sc = scrollRef.current;
    if (!sc) return;
    const max = paged ? sc.scrollWidth-sc.clientWidth : sc.scrollHeight-sc.clientHeight;
    readRatio.current = max > 0 ? (paged ? sc.scrollLeft : sc.scrollTop) / max : 0;
    const percent=Math.round(100*(windowStart+(max<=0?1:readRatio.current)*(windowEnd-windowStart))/Math.max(1,text.length));
    setProgress(percent);
    useReaderStore.getState().report({bookId:book.id,percent,label:percent+'%',capture:()=>captureText(sc),
      position:`txt:${windowStart}:${readRatio.current}:${percent}`});
  };

  const pageScroll = (dir: number) => {
    const sc = scrollRef.current;
    if(!sc)return;
    const current=paged?sc.scrollLeft:sc.scrollTop;
    const max=paged?sc.scrollWidth-sc.clientWidth:sc.scrollHeight-sc.clientHeight;
    if(dir>0&&current>=max-2&&windowEnd<text.length){scrollToOffset(windowEnd);return}
    if(dir<0&&current<2&&windowStart){scrollToOffset(windowStart-1);return}
    if(paged) sc.scrollTo({left:(Math.round(sc.scrollLeft/sc.clientWidth)+dir)*sc.clientWidth,behavior:'smooth'});
    else sc.scrollBy({top:dir*sc.clientHeight*.92,behavior:'smooth'});
  };

  const reveal = (el: Element, offset=0,behavior:ScrollBehavior='smooth') => {
    const sc = scrollRef.current;
    if (!sc) return;
    const range=document.createRange();
    range.selectNodeContents(el);
    const tn=el.firstChild;
    if(tn?.nodeType===Node.TEXT_NODE) {
      const at = Math.min(offset, Math.max(0,(tn.textContent?.length??0)-1));
      range.setStart(tn,at);
      range.collapse(true);
    }
    const r=range.getBoundingClientRect(), bounds=sc.getBoundingClientRect();
    if(paged) sc.scrollTo({left: Math.floor((sc.scrollLeft+r.left-bounds.left)/sc.clientWidth)*sc.clientWidth, behavior});
    else sc.scrollBy({top:r.top-bounds.top-sc.clientHeight*.35,behavior});
  };

  const scrollToOffset = (off: number) => {
    if(off<windowStart||off>=windowEnd){
      destination.current=off;
      setWindowStart(Math.floor(off/windowSize)*windowSize);
      return;
    }
    const root = bodyRef.current;
    if (!root) return;
    const els = Array.from(root.querySelectorAll<HTMLElement>('[data-off]'));
    let target: HTMLElement | null = null;
    for (const el of els) {
      const s = Number(el.dataset.off);
      const len = el.textContent?.length ?? 0;
      if (off >= s && off < s + len) {
        target = el;
        break;
      }
      if (s <= off) target = el;
    }
    if(target) reveal(target,off-Number(target.dataset.off),'instant');
  };

  useEffect(()=>{
    if(!text||!passage||passage.bookId!==book.id)return;
    const off=Math.max(0,Math.min(text.length-1,passage.offset));
    scrollToOffset(off);
    if(off<windowStart||off>=windowEnd)return;
    destination.current=null;
    const el=Array.from(bodyRef.current?.querySelectorAll<HTMLElement>('[data-off]')??[])
      .find(node=>Number(node.dataset.off)<=off&&Number(node.dataset.off)+(node.textContent?.length??0)>off);
    const node=el?.firstChild;
    if(node&&el&&CSS.highlights){
      const range=document.createRange();
      const at=off-Number(el.dataset.off);
      range.setStart(node,at);
      range.setEnd(node,Math.min(at+(passage.needle.length||passage.title.length),node.textContent?.length??0));
      CSS.highlights.set('reading-match',new Highlight(range));
    }
    useReaderStore.getState().locate(null);
  },[text,windowStart,passage]);
  useEffect(()=>{
    if(destination.current!==null){
      const target=destination.current;
      destination.current=null;
      scrollToOffset(target);
    }
  },[windowStart]);
  useEffect(()=>()=>{CSS.highlights?.delete('reading-match')},[book.id,windowStart]);

  const gotoHit = (idx: number) => {
    if (!hits.length) return;
    const i = ((idx % hits.length) + hits.length) % hits.length;
    useReaderStore.getState().review();
    setHitIdx(i);
    scrollToOffset(hits[i].start);
  };

  // ---- 分段渲染：把每段按标注切成 runs（段起点=原文精确偏移） ----
  const segments = useMemo(() => {
    const paras: Array<{ para: string; paraStart: number }> = [];
    {
      const re = /\n{2,}/g;
      let last = windowStart;
      const visible=text.slice(windowStart,windowEnd);
      let m: RegExpExecArray | null;
      while ((m = re.exec(visible))) {
        paras.push({ para: text.slice(last, windowStart+m.index), paraStart: last });
        last = windowStart+m.index + m[0].length;
      }
      paras.push({ para: text.slice(last,windowEnd), paraStart: last });
    }
    return paras.map(({ para, paraStart }) => {
      // 该段内命中的标注（已解析成功的）
      const hits = Array.from(resolved.values())
        .filter((r) => r.end > paraStart && r.start < paraStart + para.length)
        .sort((a, b) => a.start - b.start);
      const runs: Array<{ text: string; off: number; ann?: BookAnnotation; failedAnn?: BookAnnotation }> = [];
      let pos = 0;
      for (const h of hits) {
        const s = Math.max(0, h.start - paraStart);
        const e = Math.min(para.length, h.end - paraStart);
        if (s > pos) runs.push({ text: para.slice(pos, s), off: paraStart + pos });
        if (e > s) runs.push({ text: para.slice(s, e), off: paraStart + s, ann: h.ann });
        pos = Math.max(pos, e);
      }
      if (pos < para.length) runs.push({ text: para.slice(pos), off: paraStart + pos });
      // 失效标注（找不到锚点）挂在段首标灰
      return runs;
    });
  }, [text,resolved,windowStart,windowEnd]);

  const excerpt=useDraft(s=>s.draft?.source.blockId===book.id?s.draft.excerpt:undefined);
  // 滚动更新进度条时复用整篇正文，避免为每个段落重新创建元素。
  const paragraphs = useMemo(() => segments.map((runs, i) => (
        <p key={i} className="reader-para" data-heading={book.web&&(i===0||headingOffsets.has(runs[0]?.off))||undefined}>
          {runs.map((run, j) =>{
            const start=Math.max(0,(excerpt?.from??0)-run.off);
            const end=Math.min(run.text.length,(excerpt?.to??0)-run.off);
            const content=end>start?<>{run.text.slice(0,start)}<span className="ask-outline">{run.text.slice(start,end)}</span>{run.text.slice(end)}</>:run.text;
            return run.ann ? (
              <mark
                key={j}
                data-ann-id={run.ann.id}
                data-off={run.off}
                data-symbol={run.ann.type === 'symbol' ? run.ann.symbol ?? '※' : undefined}
                data-note={run.ann.type === 'note' ? run.ann.note ?? '' : undefined}
                className={`book-ann book-ann-${run.ann.type}${flashId === run.ann.id ? ' is-flash' : ''}`}
                style={
                  run.ann.type === 'highlight'
                    ? { background: 'linear-gradient(transparent 57%,color-mix(in srgb,'+run.ann.color+' var(--marker-strength, 100%),transparent) 57% 94%,transparent 94%)', color: 'inherit' }
                    : run.ann.type==='circle'?{backgroundColor:'transparent',color:'inherit'}
                    : run.ann.type === 'note'
                      ? {
                          background: 'rgba(192, 57, 43, 0.1)',
                          color: 'inherit',
                          textDecoration: `underline dotted ${run.ann.color}`,
                        }
                      : run.ann.type === 'symbol'
                        ? {
                            background: 'transparent',
                            color: 'inherit',
                            textDecoration: `underline dotted ${run.ann.color}`,
                          }
                        : {
                            background: 'transparent',
                            color: 'inherit',
                            textDecoration: `underline ${run.ann.lineStyle ?? 'wavy'} ${run.ann.color}`,
                            textDecorationThickness: `${run.ann.thickness ?? 2}px`,
                          }
                }
                title={`${run.ann.note ? `笔记：${run.ann.note} · ` : ''}点击跳到画布引文卡 · 右键删除标注`}
                onClick={() => onMarkClick(run.ann!)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  if (window.confirm('删除这条标注？（同时删除画布引文卡）')) {
                    deleteAnnotation(book, run.ann!.id);
                  }
                }}
              >
                {content}
              </mark>
            ) : (
              <span key={j} data-off={run.off}>
                {content}
              </span>
            );
          })}
          {pictures[i]?.map((src,j)=><img className="reader-picture" src={src} alt="文档插图" key={`pic-${j}`}
            onClick={()=>onImage(src)} />)}
        </p>
      )), [excerpt,segments,flashId,pictures,book,onImage,headingOffsets]);

  if (missing) return <div className="reader-missing">书文件缺失（重开文件夹或重新导入）</div>;
  if (errorText) return <div className="reader-missing">文件无法解析：{errorText}</div>;
  if (!text) return <div className="reader-missing">加载中…</div>;

  // 未找到锚点的标注（整体列表，供标灰提示）
  const orphans = book.annotations.filter((a) => !resolved.has(a.id));

  return (
    <div className="txt-shell">
      {/* 导航条：翻页 · 进度 · 目录 · 搜索 */}
      <div className="reader-nav-bar">
        <button className="tool-btn nav-arrow" title="上一页（PgUp/←）" onClick={() => pageScroll(-1)}>
          ◀
        </button>
        <div
          className="reader-progress"
          title={`当前阅读进度 ${progress}%`}
          role="progressbar" aria-label="当前阅读进度" aria-valuenow={progress}
          onClick={(e) => {
            const sc = scrollRef.current;
            if (!sc) return;
            const r = e.currentTarget.getBoundingClientRect();
            const ratio = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
            if(windowSize<text.length){scrollToOffset(Math.min(text.length-1,Math.floor(ratio*text.length)));return}
            if(paged)sc.scrollTo({left:Math.round(ratio*(sc.scrollWidth/sc.clientWidth-1))*sc.clientWidth,behavior:'smooth'});
            else sc.scrollTo({ top: (sc.scrollHeight - sc.clientHeight) * ratio, behavior: 'smooth' });
          }}
        >
          <ProgressTrack percent={progress} bookId={book.id}/>
        </div>
        <span className="reader-progress-label" title={`当前阅读进度 ${progress}%`}>{progress}%</span>
        <button className="tool-btn nav-arrow" title="下一页（PgDn/→）" onClick={() => pageScroll(1)}>
          ▶
        </button>
        <span className="toolbar-divider" />
        <button
          className={`tool-btn${navPop === 'toc' ? ' is-active' : ''}`}
          title="目录章节跳转"
          onClick={() => setNavPop(navPop === 'toc' ? 'none' : 'toc')}
        >
          📑 目录
        </button>
        <button
          className={`tool-btn${navPop === 'search' ? ' is-active' : ''}`}
          title="书内搜索"
          onClick={() => setNavPop(navPop === 'search' ? 'none' : 'search')}
        >
          🔍
        </button>

        {navPop === 'toc' && (
          <div className="reader-pop reader-pop-toc" style={{ background: theme.bg, color: theme.fg }}>
            {chapters.length === 0 ? (
              <div className="reader-pop-empty">未识别到章节标题</div>
            ) : (
              chapters.map((ch, i) => (
                <button
                  key={i}
                  className="toc-item"
                  onClick={() => {
                    scrollToOffset(ch.offset);
                    setNavPop('none');
                  }}
                >
                  {ch.title}
                </button>
              ))
            )}
          </div>
        )}
        {navPop === 'search' && (
          <div className="reader-pop reader-pop-search" style={{ background: theme.bg, color: theme.fg }}>
            <input
              className="search-input"
              placeholder="搜索书中内容…"
              value={query}
              autoFocus
              onChange={(e) => {
                setQuery(e.target.value);
                setHitIdx(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  gotoHit(hitIdx + (e.shiftKey ? -1 : 1));
                }
              }}
            />
            <span className="search-count">{hits.length ? `${hitIdx + 1}/${hits.length}` : query ? '无结果' : ''}</span>
            <button className="tool-btn" title="上一个（Shift+Enter）" onClick={() => gotoHit(hitIdx - 1)}>
              ↑
            </button>
            <button className="tool-btn" title="下一个（Enter）" onClick={() => gotoHit(hitIdx + 1)}>
              ↓
            </button>
          </div>
        )}
      </div>

      <div className={paged?'txt-scroll is-paged':'txt-scroll'} ref={scrollRef} onScroll={onScroll}
        onWheel={e=>{
          if(!paged || !e.deltaY || e.ctrlKey)return;
          if(Date.now()-lastTurn.current>350){lastTurn.current=Date.now();pageScroll(Math.sign(e.deltaY))}
        }}>
        <div
          ref={bodyRef}
          className={book.web?"reader-text web-prose":"reader-text"}
          data-book-id={book.id}
          style={{
            fontFamily: fontStack(settings.font),
            fontSize: settings.fontSize,
            fontWeight:settings.weight,
            lineHeight: settings.lineHeight,
            color: theme.fg,
            columnCount: settings.columns,
          }}
          onMouseUp={() => setTimeout(onSelect, 10)}
        >
          {windowStart>0&&<button className="tool-btn" onClick={()=>scrollToOffset(windowStart-1)}>载入上一段</button>}
          {paragraphs}
          {windowEnd<text.length&&<button className="tool-btn" onClick={()=>scrollToOffset(windowEnd)}>继续阅读下一段</button>}
      {orphans.length > 0 && (
        <p className="reader-orphan-note" style={{ color: theme.fg, opacity: 0.6 }}>
          ⚠ {orphans.length} 条标注未能在正文中定位（原文可能已改动）
        </p>
      )}

      {/* 划词工具条：高亮 / 划线 / 符号（点击展开选色选型） */}
      {toolbar && (
        <div
          className="reader-select-toolbar"
          ref={el=>{
            if(!el)return;
            const width=el.closest('.reader-body')?.clientWidth??window.innerWidth;
            const half=el.offsetWidth/2+4;
            el.style.left=Math.max(half,Math.min(toolbar.x,width-half))+'px';
            el.style.top=Math.max(el.offsetHeight+4,toolbar.y-4)+'px';
          }}
          style={{ left: toolbar.x, top: toolbar.y, background: theme.bg, color: theme.fg }}
          onMouseDown={(e) => {
            // 输入控件要能获得焦点（否则笔记/搜索输入不进去）
            if ((e.target as HTMLElement).closest('textarea, input, select')) return;
            e.preventDefault();
            e.stopPropagation();
          }}
          onMouseUp={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <button className="tool-btn reader-ask" title="只用这段选文提问" onClick={()=>{
            const {start:from,end:to}=toolbar.range;
            const st=useCanvasStore.getState();
            if(!st.layers.mine)st.toggleLayer('mine');
            setDraftReply(excerptDraft(book.id,{from,to,text:text.slice(from,to)}));
            window.getSelection()?.removeAllRanges();
            setToolbar(null);setPopover('none');
          }}>AI问</button>
          <button className="tool-btn reader-hold" title="暂存这段选文" onClick={()=>{
            const {start:from,end:to}=toolbar.range;
            hold([{id:book.id,excerpt:{from,to,text:text.slice(from,to)}}]);
            window.getSelection()?.removeAllRanges();
            setToolbar(null);setPopover('none');
          }}>暂存</button>
          <button className="tool-btn" title="收入知识库" onClick={()=>{
            const {start:from,end:to}=toolbar.range;
            capture([{id:book.id,excerpt:{from,to,text:text.slice(from,to)}}]);
            window.getSelection()?.removeAllRanges();
            setToolbar(null);setPopover('none');
          }}>收录</button>
          <button className="tool-btn circle-word" title="圈词" onClick={()=>annotate('circle','#b56440')}>圈</button>
          <button
            className={`tool-btn${popover === 'highlight' ? ' is-active' : ''}`}
            title="高亮"
            onClick={() => setPopover(popover === 'highlight' ? 'none' : 'highlight')}
          >
            高亮
          </button>
          <button
            className={`tool-btn${popover === 'underline' ? ' is-active' : ''}`}
            title="划线"
            onClick={() => setPopover(popover === 'underline' ? 'none' : 'underline')}
          >
            <span style={{ textDecoration: `underline ${lineStyle} ${DEC_COLORS[0]}` }}>划</span>
          </button>
          <button
            className={`tool-btn${popover === 'symbol' ? ' is-active' : ''}`}
            title="符号"
            onClick={() => setPopover(popover === 'symbol' ? 'none' : 'symbol')}
          >
            ※
          </button>
          <button
            className={`tool-btn${popover === 'note' ? ' is-active' : ''}`}
            title="笔记"
            onClick={() => setPopover(popover === 'note' ? 'none' : 'note')}
          >
            ✎
          </button>

          {popover === 'highlight' && (
            <div className="tool-popover">
              {HL_COLORS.map((c) => (
                <button
                  key={c}
                  className="swatch"
                  style={{ background: c }}
                  title={`高亮 ${c}`}
                  onClick={() => annotate('highlight', c)}
                />
              ))}
            </div>
          )}
          {popover === 'underline' && (
            <div className="tool-popover popover-underline">
              <div className="dec-colors">
                <span className="dec-colors-label">线型：</span>
                {LINE_STYLES.map((s) => (
                  <button
                    key={s.style}
                    className={`tool-btn${lineStyle === s.style ? ' is-active' : ''}`}
                    title={`划线·${s.label}`}
                    style={{ textDecoration: `underline ${s.style} ${DEC_COLORS[0]}` }}
                    onClick={() => setLineStyle(s.style)}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              <div className="dec-colors">
                <span className="dec-colors-label">粗细：</span>
                {THICKNESS.map((t) => (
                  <button
                    key={t.px}
                    className={`tool-btn${thickness === t.px ? ' is-active' : ''}`}
                    title={`线粗${t.label}`}
                    onClick={() => setThickness(t.px)}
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
                    title={`划线 ${c}`}
                    onClick={() => annotate('underline', c, { lineStyle, thickness })}
                  />
                ))}
              </div>
            </div>
          )}
          {popover === 'symbol' && (
            <div className="tool-popover">
              {SYMBOLS.map((s) => (
                <button
                  key={s}
                  className="tool-btn"
                  title={`符号 ${s}`}
                  onClick={() => annotate('symbol', DEC_COLORS[0], { symbol: s })}
                >
                  {s}
                </button>
              ))}
            </div>
          )}
          {popover === 'note' && (
            <div className="tool-popover popover-note">
              <textarea
                className="note-input"
                placeholder="写点笔记…"
                rows={3}
                autoFocus
                value={noteDraft}
                onChange={(e) => setNoteDraft(e.target.value)}
              />
              <button
                className="tool-btn"
                title="保存笔记（同时生成画布引文卡）"
                onClick={() => {
                  annotate('note', DEC_COLORS[0], { note: noteDraft.trim() });
                  setNoteDraft('');
                }}
              >
                保存
              </button>
            </div>
          )}
        </div>
      )}
        </div>
      </div>
    </div>
  );
}

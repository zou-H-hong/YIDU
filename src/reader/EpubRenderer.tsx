import {fontStack,installFont} from './readerFonts';
import type Contents from 'epubjs/types/contents';
import { usePageMarks } from './pageMarks';
import { useReaderStore } from './readerStore';
import { useEscape } from '../canvas/escape';
import { useEffect, useRef, useState } from 'react';
import ePub from 'epubjs';
import type Book from 'epubjs/types/book';
import type Rendition from 'epubjs/types/rendition';
import type { NavItem } from 'epubjs/types/navigation';
import type { Location } from 'epubjs/types/rendition';
import type { BookBlockData } from '../store/types';
import { assetStore } from '../assets/assetStore';
import {ProgressTrack} from './ReadingProgress';
import { BG_STYLES, type ReaderSettings } from './readerSettings';

interface Props {
  onImage:(url:string)=>void;
  book: BookBlockData;
  settings: ReaderSettings;
}

// EPUB 内的段落可能自己写死字号和行距。当前及新载入的章节共用同一套正文样式。
function applyTypography(contents:Contents,s:ReaderSettings,height:number){
  const doc=contents.document;
  if(!doc?.body)return;
  installFont(doc,s.font);
  const theme=BG_STYLES[s.bg];
  const text={
    'font-family':fontStack(s.font),
    'font-size':s.fontSize+'px',
    'line-height':String(s.lineHeight),
    'font-weight':String(s.weight),
    color:theme.fg,
  };
  const body=doc.body.style;
  for(const [name,value] of Object.entries(text))body.setProperty(name,value,'important');
  body.setProperty('background-color',theme.bg,'important');
  body.setProperty('background-image',s.bg==='night'?'none':'url("'+new URL('/paper-grain.svg',location.href).href+'")','important');
  body.setProperty('column-count',String(s.columns),'important');
  body.setProperty('--reader-image-height',Math.max(1,height-64)+'px');
  let style=doc.getElementById('reader-prose');
  if(!style){
    style=doc.createElement('style');
    style.id='reader-prose';
    doc.head.appendChild(style);
    const target='p,li,blockquote,div,span,td,dd,dt,article,section,main,a';
    // epub.js 每次测量章节都会重写内联 column-width，分栏规则需在重排后继续生效。
    style.textContent=`
      html body { column-width:auto!important; overflow-wrap:anywhere; }
      ${s.mode==='scroll'?'html body {padding-inline:clamp(12px,4%,24px)!important;column-gap:24px!important;column-fill:balance!important}':''}
      html body :is(${target}) {font-family:inherit!important;font-size:inherit!important;line-height:inherit!important;font-weight:inherit!important;color:inherit!important}
      html body :is(p,div,article,section,figure,table,pre,blockquote) {max-width:100%!important;box-sizing:border-box;}
      html body :is(figure,blockquote) {margin-inline:0!important;}
      html body pre {white-space:pre-wrap!important;}
      html body :is(img,svg) {max-width:100%!important;min-width:0!important;max-height:var(--reader-image-height)!important;height:auto!important;object-fit:contain;break-inside:avoid;box-sizing:border-box;}
    `;
    for(const el of doc.body.querySelectorAll<HTMLElement>(target)){
      if(!el.style)continue;
      for(const prop of Object.keys(text))if(el.style.getPropertyValue(prop))el.style.setProperty(prop,'inherit','important');
    }
    for(const image of doc.body.querySelectorAll<HTMLElement>('img,svg')){
      for(const prop of ['max-width','min-width','height','max-height']){
        if(image.style.getPropertyPriority(prop)==='important')image.style.removeProperty(prop);
      }
    }
  }
  // 翻页时正文高度不变，单靠 iframe 的 ResizeObserver 检测不到页数变化。
  contents.emit('resize');
}

/** 目录压平（含子级） */
function flattenToc(items: NavItem[], depth = 0): Array<{ item: NavItem; depth: number }> {
  const out: Array<{ item: NavItem; depth: number }> = [];
  for (const it of items) {
    out.push({ item: it, depth });
    if (it.subitems?.length) out.push(...flattenToc(it.subitems, depth + 1));
  }
  return out;
}

/** 章节按需加载，使用 CFI 恢复阅读位置和划词摘录。 */
export function EpubRenderer({ book, settings, onImage }: Props) {
  const {register,actions} = usePageMarks(book);
  const passage=useReaderStore(s=>s.passage);
  const jump = useReaderStore(s=>s.jumpToAnnotationId);
  const restore=useReaderStore(s=>s.restore);
  const paged = settings.mode==='pages';
  const latest=useRef(settings);
  latest.current=settings;
  const position = useRef(book.position);
  const lastTurn = useRef(0);
  const turn = (dir:number) => {
    const scroll=elRef.current?.querySelector<HTMLElement>('.epub-container');
    if(!paged && scroll) scroll.scrollBy({top:dir*scroll.clientHeight*.92, behavior:'smooth'});
    else if(dir>0) void renditionRef.current?.next();
    else void renditionRef.current?.prev();
  };
  const keys = (e:KeyboardEvent) => {
    if(e.defaultPrevented || (e.target as Element)?.closest?.('input,textarea,select,.ProseMirror,.reader-zoom'))return;
    const dir=['PageDown','ArrowRight'].includes(e.key)?1:['PageUp','ArrowLeft'].includes(e.key)?-1:0;
    if(dir){e.preventDefault();turn(dir)}
  };
  useEffect(()=>{
    window.addEventListener('keydown',keys);
    return ()=>window.removeEventListener('keydown',keys);
  },[paged]);
  const destination = jump ? book.annotations.find(a=>a.id===jump)?.locator : undefined;
  const finishRestore=()=>{
    if(restore && useReaderStore.getState().restore===restore)useReaderStore.setState({restore:null});
  };
  useEffect(()=>{
    if(restore)void renditionRef.current?.display(restore.position).then(finishRestore,finishRestore);
    else if(passage)void renditionRef.current?.display(passage.section);
    else if(destination?.cfi) void renditionRef.current?.display(destination.cfi);
    else if(destination?.section) void renditionRef.current?.display(Number(destination.section));
  },[jump,passage,restore]);
  const elRef = useRef<HTMLDivElement>(null);
  const renditionRef = useRef<Rendition | null>(null);
  const chapters=useRef(new Set<Contents>());
  const bookRef = useRef<Book | null>(null);
  const [missing, setMissing] = useState(false);
  const [toc, setToc] = useState<Array<{ item: NavItem; depth: number }>>([]);
  const [tocOpen, setTocOpen] = useState(false);
  useEscape(tocOpen, 10, () => setTocOpen(false), 'reader');
  const [progress, setProgress] = useState(0);
  const [chapter, setChapter] = useState('');

  // 初始化：载入 epub → 渲染 → 恢复 CFI 进度
  useEffect(() => {
    const blob = assetStore.get(book.assetRef.path);
    if (!blob) {
      setMissing(true);
      return;
    }
    setMissing(false);
    setToc([]);
    setProgress(0);
    let alive = true;
    const cleanup = new Map<number,()=>void>();
    let resizeTimer:number|undefined;
    const observer=new ResizeObserver(()=>{
      window.clearTimeout(resizeTimer);
      resizeTimer=window.setTimeout(()=>{
        const view=elRef.current;
        if(alive && view?.clientWidth && view.clientHeight)
          renditionRef.current?.resize(view.clientWidth,view.clientHeight);
      },100);
    });

    void blob.arrayBuffer().then((buf) => {
      if (!alive || !elRef.current) return;
      const bk = ePub(buf);
      bookRef.current = bk;
      const options = {
        flow: paged ? 'paginated' : 'scrolled-continuous',
        manager: paged ? 'default' : 'continuous',
        spread: 'none',
        gap: 32,
        width: '100%',
        height: '100%',
      };
      const rendition = bk.renderTo(elRef.current,options);
      renditionRef.current = rendition;

      // EPUB 章节是独立页面，需要单独加载两款随应用附带的字体。
      rendition.hooks.content.register((contents: Contents) => {
        const {document:doc,sectionIndex:index}=contents;
        if(!alive || !doc?.body || !elRef.current) return;
        cleanup.get(index)?.();
        const click=(e:MouseEvent)=>{
          const image=(e.target as Element).closest('img,image');
          if(!image)return;
          const src=image.getAttribute('src') || image.getAttribute('href') || image.getAttribute('xlink:href');
          if(src){e.preventDefault();onImage(new URL(src,doc.baseURI).href)}
        };
        const wheel=(e:WheelEvent)=>{
          if(!paged || !e.deltaY || e.ctrlKey)return;
          e.preventDefault();
          if(Date.now()-lastTurn.current>320) { lastTurn.current=Date.now();turn(Math.sign(e.deltaY)); }
        };
        const detach=register(doc.body,String(index),'第 '+(index+1)+' 节',range=>contents.cfiFromRange(range));
        doc.addEventListener('click',click);
        doc.addEventListener('keydown',keys);
        doc.addEventListener('wheel',wheel,{passive:false});
        cleanup.set(index,()=>{
          chapters.current.delete(contents);
          detach();
          doc.removeEventListener('click',click);
          doc.removeEventListener('keydown',keys);
          doc.removeEventListener('wheel',wheel);
        });
        const css = doc.createElement('style');
        css.textContent = `
          img,svg image {cursor:zoom-in;}
        `;
        doc.head.appendChild(css);
        if(rendition.settings.layout!=='pre-paginated'){
          chapters.current.add(contents);
          applyTypography(contents,latest.current,elRef.current.clientHeight);
        }
      });
      rendition.hooks.unloaded.register((view:{index:number})=>{
        cleanup.get(view.index)?.();
        cleanup.delete(view.index);
      });


      // CFI 进度：翻动时记录位置（节流落盘）
      rendition.on('relocated', (loc: Location) => {
        if (!alive) return;
        const cfi = loc?.start?.cfi;
        const index = loc.start.index;
        const sectionCount = bk.spine.last().index + 1;
        const displayed = loc.start.displayed;
        const fraction = displayed ? (displayed.page - 1) / Math.max(1, displayed.total) : 0;
        const pct = loc.atEnd ? 100 : Math.round(100 * (index + fraction) / Math.max(1, sectionCount));
        setProgress(pct);
        const href = loc?.start?.href ?? '';
        const navItem = bk.navigation?.get?.(href);
        setChapter(navItem?.label || '第 ' + (index+1) + ' 节');
        if (!cfi) return;
        position.current=cfi;
        useReaderStore.getState().report({bookId:book.id,position:cfi,label:pct+'%',percent:pct},
          (point,previous)=>rendition.epubcfi.compare(point.position,previous.position)<0);
      });

      const target = restore?restore.position:passage?passage.section:destination?.section ? destination.cfi || Number(destination.section) :
        position.current.startsWith('epubcfi') ? position.current : undefined;
      const initial = typeof target === 'string' ? rendition.display(target) : rendition.display(target);
      void initial.then(()=>{
        if(alive)finishRestore();
        if(alive && elRef.current)observer.observe(elRef.current);
      }).catch(()=>{if(alive)setMissing(true)});

      void bk.loaded.navigation.then((nav) => {
        if (alive && nav?.toc) setToc(flattenToc(nav.toc));
      });
    });

    return () => {
      alive = false;
      observer.disconnect();
      window.clearTimeout(resizeTimer);
      cleanup.forEach(fn=>fn());
      cleanup.clear();
      renditionRef.current?.destroy();
      bookRef.current?.destroy();
      renditionRef.current = null;
      bookRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book.id, book.assetRef.path, paged]);

  useEffect(()=>{
    if(!elRef.current)return;
    for(const contents of chapters.current)applyTypography(contents,settings,elRef.current.clientHeight);
  },[settings.font,settings.weight,settings.fontSize,settings.lineHeight,settings.columns,settings.bg]);

  if (missing) return <div className="reader-missing">书文件缺失（重开文件夹或重新导入）</div>;

  const theme = BG_STYLES[settings.bg];

  return (
    <div className="epub-wrap" style={{ color: theme.fg }}>
      {actions}
      <div className="epub-nav-bar">
        <button className="tool-btn" title="上一页" onClick={()=>turn(-1)}>‹</button>
        <button className="tool-btn" title="下一页" onClick={()=>turn(1)}>›</button>
        <button
          className="tool-btn"
          title="目录"
          onClick={() => setTocOpen(!tocOpen)}
        >
          目录
        </button>
        <span className="epub-chapter" title={chapter}>
          {chapter}
        </span>
        <span className="epub-progress" title="阅读进度">
          {progress}%
        </span>
      </div>
      <div className="reader-progress-line" role="progressbar" aria-label="当前阅读进度" aria-valuenow={progress}>
        <ProgressTrack percent={progress} bookId={book.id}/>
      </div>
      {tocOpen && (
        <div className="epub-toc" style={{ background: theme.bg }}>
          {toc.length === 0 && <div className="epub-toc-empty">目录加载中…</div>}
          {toc.map(({ item, depth }) => (
            <button
              key={`${item.id}-${item.href}`}
              className="epub-toc-item"
              style={{ paddingLeft: 10 + depth * 16 }}
              title={item.label}
              onClick={() => {
                void renditionRef.current?.display(item.href);
                setTocOpen(false);
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
      <div ref={elRef} className="epub-view" />
    </div>
  );
}

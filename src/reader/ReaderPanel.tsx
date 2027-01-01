import type {Mode} from '../blocks/cardPaint';
import {downloadWeb,usePreview} from './webPreview';
import {usePanelLayout,usePanelWidth} from './panelLayout';
import { lazy, Suspense, useLayoutEffect, useRef, useState } from 'react';
import { bookColor } from './documents';
import { ImageViewer } from './ImageViewer';
const PdfRenderer = lazy(() => import('./PdfRenderer'));
import { useCanvasStore } from '../store/canvasStore';
import { useReaderStore } from './readerStore';
import { TxtRenderer } from './TxtRenderer';
import { EpubRenderer } from './EpubRenderer';
import { ReaderSettingsBar } from './ReaderSettingsBar';
import {ReadingShortcut,ResumeReading} from './ReadingProgress';
import { BG_STYLES, loadReaderSettings, saveReaderSettings, type ReaderSettings } from './readerSettings';

/**
 * 侧边阅读面板，可换边，宽可拖，实际宽度受画布和 AI 侧栏限制。
 * 手势隔离：wheel/pointer 在面板内不传到画布。
 */
export function ReaderPanel({mode}:{mode:Mode}) {
  const [image,setImage] = useState('');
  const openBookId = useReaderStore((s) => s.openBookId);
  const [expanded,setExpanded] = useState(false);
  useLayoutEffect(()=>{
    setImage('');
    setExpanded(false);
  },[openBookId]);
  const preview=usePreview(s=>s.jobs.get(openBookId??''));
  const close = useReaderStore((s) => s.close);
  const panelWidth = useReaderStore((s) => s.panelWidth);
  const setPanelWidth = useReaderStore((s) => s.setPanelWidth);
  const block = useCanvasStore((s) => (openBookId ? s.blocks.find((b) => b.id === openBookId) : null));
  const [preferences, setSettings] = useState<ReaderSettings>(() => loadReaderSettings());
  const bg=preferences.papers?.[mode]??(mode==='dark'?'night':mode==='paper'?'paper':preferences.bg);
  const [actualWidth,setActualWidth]=useState(0);
  // 普通宽度只改变每行字数。仅在超宽且未手动分栏时，默认并排两栏。
  const columns=!preferences.columnsChosen && preferences.columns===1 && actualWidth>=1000 ? 2 : preferences.columns;
  const settings:ReaderSettings={...preferences,bg,columns};
  const dragRef = useRef<{ startX: number; startW: number } | null>(null);

  const {right,swap}=usePanelLayout();
  const panel=usePanelWidth<HTMLDivElement>('--reader-w',block?.kind==='book',setActualWidth);
  if (!openBookId || !block || block.kind !== 'book') return null;

  const link=block.web?.linkOnly;
  const current=link&&preview?.id===block.id&&preview.path===block.assetRef.path?preview:undefined;
  const theme = BG_STYLES[settings.bg];

  const applySettings = (patch: Partial<ReaderSettings>) => {
    // 函数式更新：连续快速点击不丢更新
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      if(patch.bg){
        next.papers={...prev.papers,[mode]:patch.bg};
        if(mode!=='parallel')next.bg=prev.bg;
      }
      saveReaderSettings(next);
      return next;
    });
  };

  return (
    <div
      className="reader-panel" data-paper={settings.bg} ref={panel}
      style={{ ['--book' as string]:bookColor(block), width: panelWidth, background: theme.bg, color: theme.fg }}
      onWheel={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {/* 标题条 */}
      <div className="reader-head">
        <span className="reader-title" title={block.fileName}>
          <i /> {current?.title??block.fileName}
        </span>
        <ResumeReading/>
        <button className="tool-btn" title="阅读器与 AI 侧栏左右互换" aria-label="左右换位" onClick={swap}>⇄</button>
        <button className="tool-btn" title="阅读排版" aria-expanded={expanded}
          onClick={()=>setExpanded(value=>!value)}>排版 {expanded?'⌃':'⌄'}</button>
        <button className="tool-btn" onClick={close} title="关闭阅读" aria-label="关闭阅读">
          ✕
        </button>
      </div>
      {block.web&&<div className="web-source">
        {link?<span>{current?'正在保存图文…':'仅网址'}</span>:<span>本地副本 · {new Date(block.web.savedAt).toLocaleDateString()}</span>}
        {!!block.web.missed&&<span>{block.web.missed} 张图片未保存</span>}
        {/^https?:\/\//i.test(block.web.url)&&<a href={block.web.url} title={block.web.url} target="_blank" rel="noopener noreferrer">打开原网页 ↗</a>}
      </div>}
      {expanded&&<ReaderSettingsBar fixed={block.format==='pdf'} settings={settings} onChange={applySettings} />}
      {/* 正文 */}
      <div className={`reader-body${block.format === 'epub' ? ' reader-body-epub' : ''}`} data-mode={settings.mode}>
        {link&&!current?.blob?<div className="web-empty">
          <p>{block.web?.url}</p>
          <button disabled={!!current} className="tool-btn web-read" onClick={()=>void downloadWeb(block)}>
            {current?'正在提取正文…':'重试下载'}</button>
          {!current&&<small>可从「保存网页」粘贴正文。</small>}
        </div>:block.format === 'pdf' ? (
          <Suspense fallback={<div className="reader-missing">加载 PDF…</div>}>
            <PdfRenderer key={block.id} book={block} mode={settings.mode} />
          </Suspense>
        ) : block.format === 'epub' ? (
          <EpubRenderer key={block.id} onImage={setImage} book={block} settings={settings} />
        ) : (
          <TxtRenderer key={block.id} onImage={setImage} book={block} settings={settings} />
        )}
        <ReadingShortcut paper={theme.bg}/>
      </div>
      {image && <ImageViewer src={image} close={()=>setImage('')} />}
      {/* 分隔条：拖动调宽 */}
      <div
        className="reader-divider"
        onPointerDown={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          dragRef.current = { startX: e.clientX, startW: panel.current?.offsetWidth??panelWidth };
        }}
        onPointerMove={(e) => {
          const d = dragRef.current;
          if (d) setPanelWidth(d.startW + (right?-1:1)*(e.clientX - d.startX));
        }}
        onPointerUp={() => (dragRef.current = null)}
      />
    </div>
  );
}

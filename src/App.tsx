import {DockIcon} from './canvas/DockIcon';
import {PaperMode,papers,type Mode} from './blocks/cardPaint';
import {WebImport,openWeb} from './reader/WebImport';
import {usePanelLayout} from './reader/panelLayout';
import { BackgroundProgress } from './ai/ActivityView';
import { useEffect, useRef, useState,useLayoutEffect } from 'react';
import { useEscape } from './canvas/escape';
import { stepHistory, useHistory } from './canvas/history';
import { CanvasViewport } from './canvas/CanvasViewport';
import { CanvasNavigation, NearestGuide } from './canvas/CanvasNavigation';
import { useCanvasStore } from './store/canvasStore';
import { useConnectStore } from './edges/connectStore';
import { anchorRegistry } from './anchors/AnchorRegistry';
import { useLibrary } from './storage/useAutosave';
import { StorageBar } from './storage/StorageBar';
import {sampleKey} from './storage/example';
import { SettingsPanel } from './ai/SettingsPanel';
import {onHold} from './ai/holding';
import { ReaderPanel } from './reader/ReaderPanel';
import {KnowledgeHub,KnowledgeBar} from './knowledge/Knowledge';

const textures={smooth:'素面',grain:'细纹',fiber:'纤维',laid:'帘纹'};
type Texture=keyof typeof textures;
export default function App() {
  const [preferred,setMode]=useState<Mode>(()=>{
    const saved=localStorage.getItem('text-canvas.layout');
    return saved==='dark'||saved==='parallel'||saved==='classic'?saved:'paper';
  });
  const [preferredTexture,setTexture]=useState<Texture>(()=>{
    const saved=localStorage.getItem('text-canvas.texture');
    return saved==='smooth'||saved==='grain'||saved==='laid'?saved:'fiber';
  });
  const active = useLibrary(s=>s.active);
  const busy = useLibrary(s=>s.busy);
  const [sampleMode,setSampleMode]=useState<Mode>('paper');
  const sampleId=useLibrary(s=>s.sampleId);
  const sample=(sampleId ?? localStorage.getItem(sampleKey))===active;
  const [sampleTexture,setSampleTexture]=useState<Texture>('fiber');
  const texture=sample?sampleTexture:preferredTexture;
  const mode=sample?sampleMode:preferred;
  useLayoutEffect(()=>{
    const root=document.documentElement;
    root.dataset.theme=mode;
    root.dataset.texture=mode==='dark'?'smooth':texture;
    root.style.setProperty('--paper-bg',papers[mode].canvas);
    root.style.setProperty('--text-paper',papers[mode].card);
  },[mode,texture]);
  const readerRight=usePanelLayout(s=>s.right);
  const history = useHistory();
  const ready = useLibrary(s=>s.ready);
  const removeAiEdges = useCanvasStore((s) => s.removeAiEdges);
  const aiEdgeCount = useCanvasStore((s) => s.edges.filter((e) => e.kind === 'ai').length);
  const layers = useCanvasStore((s) => s.layers);
  const toggleLayer = useCanvasStore((s) => s.toggleLayer);
  const [more,setMore]=useState(false);
  const moreRef=useRef<HTMLDivElement>(null);
  useEscape(more,70,()=>setMore(false));
  useEffect(()=>{
    if(!more)return;
    const outside=(e:PointerEvent)=>{if(!moreRef.current?.contains(e.target as Node))setMore(false)};
    document.addEventListener('pointerdown',outside,true);
    return ()=>document.removeEventListener('pointerdown',outside,true);
  },[more]);
  const [showAiSettings, setShowAiSettings] = useState(false);
  const [showAiSidebar, setShowAiSidebar] = useState(false);
  useEffect(()=>{
    const reveal=()=>setShowAiSidebar(true);
    window.addEventListener('knowledge-show-chat',reveal);
    return ()=>window.removeEventListener('knowledge-show-chat',reveal);
  },[]);
  useEffect(()=>onHold(()=>setShowAiSidebar(true)),[]);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    if (window.location.hash === '#demo') {
      useCanvasStore.getState().seedDemo();
    }
    // 供自动化测试/调试访问
    const w = window as unknown as Record<string, unknown>;
    w.__canvasStore = useCanvasStore;
    w.__anchorRegistry = anchorRegistry;
    w.__connectStore = useConnectStore;
  }, []);

  return (
    <div className="app-root" data-reader-right={readerRight}>
      {ready && <div className="canvas-stage" key={active} inert={busy}>
        <PaperMode.Provider value={mode}>
        <CanvasViewport aiOpen={showAiSidebar} toggleAi={()=>setShowAiSidebar(x=>!x)} onOpenSettings={()=>setShowAiSettings(true)} />
        </PaperMode.Provider>
        <NearestGuide />
      </div>}
      <div className="top-bar">
        <span className="top-bar-brand" role="img" aria-label="已读">已读</span>
        <span className="toolbar-divider" />
        <StorageBar />
        <KnowledgeBar/>
        <span className="toolbar-divider" />
        <CanvasNavigation />
        <span className="toolbar-divider" />
        <button className={`tool-btn${showAiSidebar ? ' is-active' : ''}`}
          title="展开/收起 AI 侧边栏" aria-label="AI 侧栏" aria-expanded={showAiSidebar}
          onClick={() => setShowAiSidebar(x=>!x)}><DockIcon name="sidebar"/></button>
        <div className="view-options" ref={moreRef}>
          <button className="tool-btn more-options" title="更多选项" aria-label="更多选项" aria-expanded={more}
            onClick={()=>setMore(!more)}>•••</button>
          <div hidden={!more} className="top-menu-pop view-menu">
          <div className="reading-modes" role="group" aria-label="画布外观">
            {(Object.keys(papers) as Mode[]).map(id=><button key={id} data-mode={id} aria-pressed={mode===id}
              onClick={()=>{
                if(sample)setSampleMode(id);
                else {setMode(id);localStorage.setItem('text-canvas.layout',id)}
                setMore(false);
              }}>
              <i/>{papers[id].name}</button>)}
          </div>
          {mode!=='dark'&&<div className="paper-textures" role="group" aria-label="画布纸纹">
            {(Object.keys(textures) as Texture[]).map(id=><button key={id} data-texture={id} aria-pressed={texture===id}
              onClick={()=>{if(sample)setSampleTexture(id);else {setTexture(id);localStorage.setItem('text-canvas.texture',id)}}}>{textures[id]}</button>)}
          </div>}
          <div className="top-menu-sep"/>
          <button className="tool-btn" onClick={()=>{setMore(false);openWeb()}}>保存网页</button>
          <button className="tool-btn" disabled={!history.undo} onClick={()=>{stepHistory('undo');setMore(false)}}>撤销　Ctrl+Z</button>
          <button className="tool-btn" disabled={!history.redo} onClick={()=>{stepHistory('redo');setMore(false)}}>重做　Ctrl+Y</button>
          <div className="top-menu-sep"/>
        <button
          className={`tool-btn layer-mine${layers.mine ? ' is-active' : ''}`}
          title="我的思考层 显示/隐藏"
          onClick={() => toggleLayer('mine')}
        >
          我的思考
        </button>
        <button
          className={`tool-btn layer-ai${layers.ai ? ' is-active' : ''}`}
          title="AI 辅助层 显示/隐藏"
          onClick={() => toggleLayer('ai')}
        >
          AI 辅助
        </button>

        {aiEdgeCount > 0 && (
          <button
            className="tool-btn"
            title="删除全部 AI 生成的功能性连接"
            onClick={() => {
              if (window.confirm(`清理全部 ${aiEdgeCount} 条 AI 连接？`)) removeAiEdges();
            }}
          >
            清理 AI 线({aiEdgeCount})
          </button>
        )}

        <button
          className={`tool-btn${showAiSettings ? ' is-active' : ''}`}
          title="AI 接入设置"
          onClick={() => {setMore(false);setShowAiSettings(true)}}
        >
          AI 设置
        </button>
          </div>
        </div>
      </div>
      {showAiSettings && <SettingsPanel onClose={() => {
        setShowAiSettings(false);
        requestAnimationFrame(()=>document.querySelector<HTMLTextAreaElement>('.branch-prompt textarea')?.focus());
      }} />}
      <KnowledgeHub/>
      <WebImport/>
      <ReaderPanel mode={mode} key={'reader-'+active} />
      <BackgroundProgress/>
    </div>
  );
}

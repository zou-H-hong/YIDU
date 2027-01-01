import {BookIcon} from '../knowledge/Knowledge';
import {panel as openKnowledge,capture} from '../knowledge/library';
import {jump,referenceRow} from '../knowledge/navigation';
import {nextSteps,steps,savesReading} from './readingTools';
import {SentImages} from './ChatImages';
import {measureMembers} from '../canvas/groupBounds';
import {DiagramView} from './DiagramView';
import {pinAnswer} from './useGeneration';
import {CopyQuestion} from './AnswerHeader';
import {locateExcerpt} from './locateExcerpt';
import {getBlockWorldRect} from '../edges/edgeGeometry';
import {usePanelLayout,usePanelWidth} from '../reader/panelLayout';
import type {AskBooks} from './BookSearch';
import {useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import {blockSummary} from './useCanvasQuestion';
import './conversation.css';
import {useReaderStore} from '../reader/readerStore';
import { ActivityDetails,RecentActivity } from './ActivityView';
import { useCanvasStore } from '../store/canvasStore';
import { area } from '../canvas/CanvasNavigation';
import { centerOf, focusAt } from '../canvas/coords';
import { memberCount } from '../store/groups';
import { onAiLayer } from '../store/types';
import { isAnswer, type AnswerBlock } from './branch';
import { docText } from '../canvas/duplicate';
import type { Block, Edge, EdgeEndpoint } from '../store/types';

type Reference=AnswerBlock['generation']['sources'][number];

function ReplySources({count,children}:{count:number;children:ReactNode}){
  const list=<div className="ai-refs reply-sources" aria-label="提问引用">{children}</div>;
  return count>6?<details className="reply-bundle"><summary>引用 {count} 项</summary>{list}</details>:list;
}

interface Props {
  again:(refs:Reference[],text:string)=>void;
  forget:(id:string)=>void;
  prepare:AskBooks;
  busy:boolean;
  footer:ReactNode;
  open: boolean;
  onClose: () => void;
  onOpenSettings: () => void;
}

const MIN_W = 260;
const MAX_W = 520;
const DEFAULT_W = 364;

function endpointBlockId(ep: EdgeEndpoint): string | null {
  if (ep.target.type === 'point') return null;
  return ep.target.blockId;
}

export function AiSidebar({ again,forget,prepare,busy,footer,open, onClose, onOpenSettings }: Props) {
  const [width, setWidth] = useState(DEFAULT_W);
  const dragRef = useRef<{ startX: number; startW: number } | null>(null);
  const blocks = useCanvasStore((s) => s.blocks);
  const groups = useCanvasStore(s=>s.groups);
  const icons=useCanvasStore(s=>s.icons);
  const edges = useCanvasStore((s) => s.edges);
  const setViewport = useCanvasStore((s) => s.setViewport);
  const setSelection = useCanvasStore((s) => s.setSelection);

  const {right,swap}=usePanelLayout();
  const panel=usePanelWidth<HTMLElement>('--ai-side-w',open);

  const [copied,markCopy]=useState('');
  const body=useRef<HTMLDivElement>(null);
  const side=useCanvasStore(s=>s.sidebarAnswers);
  const hidden=useCanvasStore(s=>s.hiddenReplies);
  const placed=new Set(blocks.map(b=>b.id));
  const answers=open?[...blocks,...side.filter(b=>!placed.has(b.id))].filter(isAnswer).filter(b=>!hidden.includes(b.id))
    .sort((a,b)=>(a.generation.createdAt??0)-(b.generation.createdAt??0)):[];
  const latest=answers.at(-1);
  useLayoutEffect(()=>{
    if(!open||!body.current||!latest)return;
    const last=body.current.querySelector<HTMLElement>('.ai-reply:last-child');
    if(last)body.current.scrollTop+=last.getBoundingClientRect().top-body.current.getBoundingClientRect().top-12;
  },[open,latest?.id]);
  function removeReply(id:string){
    const keep=placed.has(id);
    if(!window.confirm(keep?'从侧栏删除这组问答？画布上的卡片会保留。':'删除这组问答和随附图片？'))return;
    forget(id);
    useCanvasStore.setState(s=>({
      sidebarAnswers:s.sidebarAnswers.filter(b=>b.id!==id),
      hiddenReplies:keep?[...s.hiddenReplies,id]:s.hiddenReplies,dirty:true
    }));
  }
  async function copy(b:Block){
    if(b.kind!=='text')return;
    try{
      await navigator.clipboard.writeText(docText(b.doc));
      markCopy(b.id);
      window.setTimeout(()=>markCopy(''),1600);
    }catch{window.alert('无法写入剪贴板，请选中回答后复制。')}
  }
  if (!open) return null;
  const answerIds=new Set(blocks.filter(isAnswer).map(b=>b.id));
  const aiEdges = edges.filter(e=>e.kind==='ai' &&
    !(e.to.target.type==='block' && answerIds.has(e.to.target.blockId)));

  const jumpToBlock = (blockId: string,excerpt?:Reference['excerpt']) => {
    const st = useCanvasStore.getState();
    st.setEditingBlock(null);
    CSS.highlights?.delete('ai-excerpt');
    const group=st.groups.find(g=>g.id===blockId);
    if(group){
      if(!st.layers.mine)st.toggleLayer('mine');
      setViewport(focusAt(area(),centerOf(group),st.viewport.zoom));
      setSelection({type:'group',groupId:group.id});
      return;
    }
    const b = st.getBlock(blockId);
    if(!b){
      const shape=st.icons.find(i=>i.id===blockId);
      const edge=st.edges.find(e=>e.id===blockId);
      if(shape||edge){
        if(!st.layers.mine)st.toggleLayer('mine');
        st.setSelection(shape?{type:'icon',iconId:blockId}:{type:'edge',edgeId:blockId});
        requestAnimationFrame(()=>{
          const box=measureMembers().get(blockId);
          if(box)setViewport(focusAt(area(),centerOf(box),st.viewport.zoom));
        });
        return;
      }
      document.getElementById('reply-'+blockId)?.scrollIntoView({block:'center',behavior:'smooth'});
      return;
    }
    if(b.kind==='book'&&excerpt){
      useReaderStore.getState().locate({bookId:b.id,title:b.fileName,section:excerpt.section??0,
        offset:excerpt.from,needle:excerpt.text,excerpt:excerpt.text});
      return;
    }
    const layer=onAiLayer(b)?'ai':'mine';
    if(!st.layers[layer])st.toggleLayer(layer);
    setSelection({ type: 'block', blockIds: [blockId] });
    // 等待隐藏图层和只读编辑器重新挂载，再按实际卡片尺寸居中。
    requestAnimationFrame(()=>{
      const current=useCanvasStore.getState().getBlock(blockId);
      if(!current)return;
      const rect=getBlockWorldRect(current);
      const view=area();
      const zoom=Math.min(Math.max(st.viewport.zoom,0.8),view.w/rect.w,view.h/rect.h);
      setViewport(focusAt(view,centerOf(rect),zoom));
      if(excerpt)requestAnimationFrame(()=>locateExcerpt(blockId,excerpt));
    });
  };

  const renderRef = (ep: EdgeEndpoint, prefix: string) => {
    const id = endpointBlockId(ep);
    if (!id) return null;
    const b = blocks.find((x) => x.id === id);
    const group=groups.find(g=>g.id===id);
    return (
      <button
        key={`${prefix}-${id}`}
        className="ref-chip"
        title="点击跳转到引用源"
        onClick={() => jumpToBlock(id)}
      >
        <span className="ref-chip-text">
          {prefix} {group ? `群组 · ${memberCount(group)} 项` : blockSummary(b)}
        </span>
        <span className="ref-chip-jump">↗</span>
      </button>
    );
  };

  return (
    <aside
      className="ai-sidebar" ref={panel}
      style={{ width }}
      onWheel={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <div
        className="ai-sidebar-divider"
        onPointerDown={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          dragRef.current = { startX: e.clientX, startW: panel.current?.offsetWidth??width };
        }}
        onPointerMove={(e) => {
          const d = dragRef.current;
          if (!d) return;
          setWidth(Math.max(MIN_W, Math.min(MAX_W, d.startW + (right?-1:1)*(d.startX - e.clientX))));
        }}
        onPointerUp={() => (dragRef.current = null)}
      />

      <div className="ai-sidebar-head">
        <span className="ai-sidebar-title">✦ AI 对话</span>
        <div className="ai-sidebar-actions">
          {aiEdges.length > 0 && (
            <button
              className="tool-btn"
              title="删除全部 AI 关联"
              onClick={() => {
                if (window.confirm(`清理这 ${aiEdges.length} 条 AI 关联？`)) {
                  const ids=new Set(aiEdges.map(e=>e.id));
                  useCanvasStore.setState(s=>({edges:s.edges.filter(e=>!ids.has(e.id)),dirty:true}));
                }
              }}
            >
              清空({aiEdges.length})
            </button>
          )}
          <button className="tool-btn" title="浏览知识库" aria-label="浏览知识库" onClick={()=>openKnowledge('browse')}><BookIcon/></button>
          <button className="tool-btn" title="阅读器与 AI 侧栏左右互换" aria-label="左右换位" onClick={swap}>⇄</button>
          <button className="tool-btn" title="AI 接入设置" onClick={onOpenSettings}>
            ⚙
          </button>
          <button className="tool-btn" title="收起侧边栏" onClick={onClose}>
            ✕
          </button>
        </div>
      </div>

      <div className="ai-sidebar-body" ref={body}>
        <RecentActivity/>
        {aiEdges.length>0&&<details className="ai-links" open={!answers.length}>
          <summary>画布关联（{aiEdges.length}）</summary>
          {aiEdges.map((edge: Edge) => (
            <div key={edge.id} className="ai-side-card">
              <div className="ai-side-card-head">
                <span>✦ AI 关联</span>
                {edge.ai?.score !== undefined && <span>{Math.round(edge.ai.score * 100)}%</span>}
              </div>
              <div>{edge.ai?.reason || edge.label?.text || '语义相关'}</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {renderRef(edge.from, '源')}
                {renderRef(edge.to, '连')}
              </div>
            </div>
          ))}
        </details>}
        {!aiEdges.length&&!answers.length&&<div className="ai-sidebar-empty">
          <strong>想从哪里开始？</strong>
          可直接提问，或点下方的「＋」引用文档和选中的文字块。需要保留在画布上的回答，可点「放到画布」。
        </div>}
        {answers.map(b=><div className="ai-reply" id={'reply-'+b.id} key={b.id}>
          <div className="ai-question"><span>{b.generation.prompt}</span><CopyQuestion text={b.generation.prompt}/></div>
          <SentImages images={b.generation.images}/>
          {!!b.generation.sources.length&&<ReplySources count={b.generation.sources.length}>
            {b.generation.sources.map((ref,index)=>{
              const node=blocks.find(n=>n.id===ref.id)??side.find(n=>n.id===ref.id);
              const drawn=icons.some(i=>i.id===ref.id)||edges.some(e=>e.id===ref.id)||node?.kind==='image';
              const external=referenceRow(ref.id);
              const exists=!!external||drawn||!!node||groups.some(g=>g.id===ref.id);
              const badge=drawn?'图':ref.excerpt?'选':node?.kind==='book'?node.format.toUpperCase():
                node?.kind==='quote'?'摘':node&&isAnswer(node)?node.generation.bookmark.label:
                node?.kind==='ai-source'?'源':node?'文':'组';
              const label=ref.excerpt?ref.excerpt.text:ref.label;
              return <button key={index} className="ref-chip" disabled={!exists}
                onClick={()=>external?jump(external):jumpToBlock(ref.id,ref.excerpt)} title={exists?label+(node&&!placed.has(node.id)?' · 定位到侧栏':' · 定位到画布'):label+' · 来源已移除'}>
                <span className="ref-type" aria-hidden>{external?'库':exists?badge:'×'}</span>
                <span className="ref-chip-text">{label}</span>
                <span aria-hidden>{exists?'↗':'已移除'}</span>
              </button>;
            })}
          </ReplySources>}
          {b.generation.approach&&<small className="answer-mode">{b.generation.approach}{b.generation.approach==='SVG 图解'&&!b.generation.diagram?' · 未得到有效图形，已保留文字':''}</small>}
          <DiagramView value={b.generation.diagram}/>
          <div className="ai-answer-body">{docText(b.doc)}</div>
          {!!b.generation.passages?.length&&<details className="answer-evidence">
            <summary>查阅原文 · {b.generation.passages.length} 段</summary>
            <div className="book-results">
              {b.generation.passages.map((p,i)=><button key={i} disabled={!blocks.some(b=>b.id===p.bookId&&b.kind==='book')}
                onClick={()=>useReaderStore.getState().locate({...p})}>
                <b>[{i+1}] {b.generation.sources.find(s=>s.id===p.bookId)?.label} · {p.title}</b>
                <span>{p.excerpt}</span>
              </button>)}
            </div>
          </details>}
          <div className="reply-actions">
            <button title="复制回答" onClick={()=>void copy(b)}>{copied===b.id?'已复制':
              <svg viewBox="0 0 20 20" height="16" width="16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
                <rect x="6" y="3" width="11" height="11" rx="2"/><path d="M3 6v9q0 2 2 2h9"/>
              </svg>}</button>
            <button disabled={busy} onClick={()=>prepare([b.id],'')}>{b.generation.approach==='联想'?'深入讨论':'追问'}</button>
            <span title={b.generation.model}>{b.generation.model}</span>
            {placed.has(b.id)?<button className="locate-answer" title="定位到画布上的回答" onClick={()=>jumpToBlock(b.id)}>回答 {b.generation.bookmark.label} ↗</button>:
            <button className="pin-answer" title="放到画布" aria-label="放到画布" onClick={()=>{if(pinAnswer(b))jumpToBlock(b.id)}}>
              <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M9 3H4a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-5M10 10l7-7m-5 0h5v5"/>
              </svg>
            </button>}
            <button aria-label="收入知识库" title="收入知识库" disabled={busy} onClick={()=>capture([{id:b.id}],b.generation.approach==='人物卡'?'people':'concept')}><BookIcon/></button>
            <button className="delete-reply" disabled={busy} title="删除侧栏问答" aria-label="删除侧栏问答" onClick={()=>removeReply(b.id)}>
              <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M3 5h14M8 5V3h4v2M5 5l1 12h8l1-12M8.5 8v6m3-6v6"/>
              </svg>
            </button>
          </div>
          <ActivityDetails row={b.generation.activity}/>
          {b.id===latest?.id&&!busy&&<div className="follow-ups">
            {b.generation.approach==='联想'?<button onClick={()=>again(b.generation.sources,docText(b.doc))}>换个角度<span>→</span></button>:
            nextSteps(docText(b.doc).slice(0,2000),b.generation.approach,b.generation.prompt).map(key=>
              <button key={key} title={savesReading(key)?'直接发送并保存到共读群组':'直接发送'}
                onClick={()=>prepare([b.id],steps[key],true)}>{steps[key]}<span>→</span></button>)}
          </div>}
        </div>)}
      </div>

      {footer}
    </aside>
  );
}

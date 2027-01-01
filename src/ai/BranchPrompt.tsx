import {useDocumentInk} from '../edges/documentInk';
import {useChatImages} from './ChatImages';
import {drawingRefs} from './visualContext';
import {VisionWarning} from './readingTools';
import {outline} from '../editor/askOutline';
import {ReadChoice} from './ReadChoice';
import type {ReadMode} from './reading';
import {useGeneration,writeText} from './useGeneration';
import {Progress} from './ActivityView';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import { portNodes } from '../store/groups';
import { onAiLayer } from '../store/types';
import { area } from '../canvas/CanvasNavigation';
import { worldToScreen } from '../canvas/coords';
import { useEscape } from '../canvas/escape';
import { GlowLine } from '../edges/LineInk';
import { useConnectStore } from '../edges/connectStore';
import { branchRoute, cardSize, fromBlock, materials, prepareMaterials, type Draft } from './branch';
import './branch.css';

type Props={draft:Draft;onClose:()=>void;onOpenSettings:()=>void};
const store=useCanvasStore.getState;
const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(v,b));

export function BranchPrompt({draft,onClose,onOpenSettings}:Props){
  const ink=useDocumentInk();
  const vp=useCanvasStore(s=>s.viewport);
  const blocks=useCanvasStore(s=>s.blocks);
  const groups=useCanvasStore(s=>s.groups);
  const layers=useCanvasStore(s=>s.layers);
  const [{own,related,group}]=useState(()=>{
    const st=store();
    const context=materials(draft.source,st.blocks.filter(b=>onAiLayer(b)?st.layers.ai:st.layers.mine),
      st.layers.mine?st.groups:[],st.edges);
    const group=st.groups.find(g=>g.id===draft.source.blockId);
    if(group){
      const refs=drawingRefs(st.blocks,st.edges,st.icons);
      const drawn=[...group.iconIds,...group.edgeIds].flatMap(id=>refs.get(id)??[]);
      if(drawn.length)context.own=[...context.own.filter(m=>m.id!==group.id),...drawn];
    }
    if(draft.excerpt){
      const text=draft.excerpt.text.trim();
      context.own=[{id:draft.source.blockId,label:'选文 · '+text.replace(/\s+/g,' ').slice(0,28),
        body:text.slice(0,12000),original:text,limited:text.length>12000}];
    }
    return context;
  });
  const [included,setIncluded]=useState(()=>new Set(own.map(m=>m.id)));
  const mark=included.has(draft.source.blockId)?draft.excerpt:null;
  useLayoutEffect(()=>{
    if(!mark)return;
    outline(draft.source.blockId,mark);
    return ()=>outline(draft.source.blockId,null);
  },[draft,mark]);
  const [details,setDetails]=useState(false);
  const [adding,setAdding]=useState(false);
  const [filter,setFilter]=useState('');
  const toggle=(id:string)=>setIncluded(prev=>{
    const next=new Set(prev);
    if(next.has(id))next.delete(id);else next.add(id);
    return next;
  });
  const [prompt,setPrompt]=useState('');
  const [mode,setMode]=useState<ReadMode>(group&&!own.some(item=>item.visual)?'notes':'local');
  const {warning,dismiss,pending,error,models,config,pick,stop,send:generate}=useGeneration(onOpenSettings);
  const busy=!!pending;
  const input=useRef<HTMLTextAreaElement>(null);
  const photos=useChatImages(busy,()=>input.current?.focus());
  const panel=useRef<HTMLFormElement>(null);
  const {all,options,byId}=useMemo(()=>{
    const live=new Map(blocks.filter(b=>onAiLayer(b)?layers.ai:layers.mine).map(b=>[b.id,b]));
    const base=[...own,...related].filter(m=>m.visual||live.has(m.id)||m.id===draft.source.blockId);
    const known=new Set(base.map(m=>m.id));
    const extra=[...live.values()].filter(b=>!known.has(b.id)&&(adding||included.has(b.id))&&
      ['book','ai-source','text','quote','image'].includes(b.kind)).map(fromBlock);
    const all=[...base,...extra];
    const options=all.filter(m=>!own.includes(m)&&['book','ai-source','text','quote','image'].includes(live.get(m.id)?.kind??''))
      .sort((a,b)=>Number(live.get(b.id)?.kind==='book')-Number(live.get(a.id)?.kind==='book'));
    return {all,options,byId:live};
  },[blocks,layers,own,related,adding,included,draft]);
  const items=prepareMaterials(all.filter(m=>included.has(m.id)));
  const books=blocks.filter(b=>b.kind==='book').filter(b=>!draft.excerpt||b.id!==draft.source.blockId).filter(b=>items.some(m=>m.id===b.id));
  const hasBooks=books.length>0;
  const firstBook=mode!=='notes'&&books.find(b=>b.id===items[0]?.id);
  const contextName=group?'群组':firstBook?firstBook.fileName:items[0]?.label||'无引用';
  const query=filter.trim().toLowerCase();
  const matching=adding?options.filter(m=>m.label.toLowerCase().includes(query)):[];
  const closeList=()=>{setDetails(false);setAdding(false);setFilter('');input.current?.focus()};
  const {x,y}=worldToScreen(draft.pos,vp);
  const route=branchRoute(draft.source,draft.pos,portNodes(blocks,groups));
  const source=blocks.find(b=>b.id===draft.source.blockId);
  const visible=source && onAiLayer(source) ? layers.ai : layers.mine;
  const cancel=()=>{
    stop();
    const id=draft.source.blockId;
    if(store().selection.type==='none'){
      if(group)store().setSelection({type:'group',groupId:id});
      else store().setSelection({type:'block',blockIds:[id]});
    }
    onClose();
  };
  useEscape(true,78,()=>{if(details||adding)closeList();else if(busy)stop();else cancel()});
  useEffect(()=>{
    if(busy || prompt || photos.files.length || included.size!==own.length || own.some(m=>!included.has(m.id)))return;
    // 空草稿在切换绘图工具时让出画布，已有输入的草稿仍可继续编辑。
    const clear=(e:PointerEvent)=>{
      if((e.target as Element).closest('.canvas-dock,.dock-ai,.canvas-world,.canvas-viewport'))onClose();
    };
    const unsubscribe=useConnectStore.subscribe(s=>{if(s.mode!=='none')onClose()});
    window.addEventListener('pointerdown',clear,true);
    return ()=>{unsubscribe();window.removeEventListener('pointerdown',clear,true)};
  },[busy,prompt,photos.files.length,included,own,onClose]);
  useEffect(()=>{if(!route || !visible)onClose()},[!!route,visible,onClose]);
  useLayoutEffect(()=>{
    const box=panel.current;
    if(!box)return;
    const position=()=>{
      const view=area();
      const minY=view.y-6,bottom=view.y+view.h+8;
      box.style.maxHeight=Math.max(80,bottom-minY)+'px';
      box.style.width=Math.min(356,view.w+24)+'px';
      const {width,height}=box.getBoundingClientRect();
      const below=y+cardSize.h*vp.zoom+12;
      const top=below+height<=bottom || y-height-12<minY ? below : y-height-12;
      box.style.top=clamp(top,minY,bottom-height)+'px';
      box.style.left=clamp(x+(cardSize.w*vp.zoom-width)/2,view.x-12,view.x+view.w+12-width)+'px';
    };
    position();
    const resize=new ResizeObserver(position);
    resize.observe(box);
    const panels=new MutationObserver(position);
    panels.observe(document.documentElement,{attributes:true,attributeFilter:['style']});
    window.addEventListener('resize',position);
    return ()=>{resize.disconnect();panels.disconnect();window.removeEventListener('resize',position)};
  },[x,y,vp.zoom]);
  if(!route || !visible)return null;

  async function send(){
    closeList();
    if(await generate({prompt,items,mode,draft,files:photos.files}))onClose();
  }
  return <>
    <VisionWarning message={warning} dismiss={dismiss}/>
    <svg className="branch-wire" aria-hidden="true">
      <g transform={`translate(${vp.x} ${vp.y}) scale(${vp.zoom})`}>
        <GlowLine curve={route.curve} id={draft.id} accent={ink(draft.source)}/>
      </g>
    </svg>
    <div className="branch-card" style={{left:x,top:y,width:cardSize.w,height:cardSize.h,transform:`scale(${vp.zoom})`}}
      onClick={()=>input.current?.focus()} aria-label="待生成的 AI 文本框">
      <div className="answer-tag"><span>✦ AI</span></div>
      {pending?<Progress row={pending}/>:<div>回答将显示在这里</div>}
    </div>
    <form {...photos.events} className="branch-prompt" ref={panel} role="dialog" aria-label="沿线生成" onSubmit={e=>{e.preventDefault();void send()}}>
      <div className="branch-head">
        <button type="button" className="branch-context" aria-expanded={details} onClick={()=>{setAdding(false);setDetails(!details)}}>
          <span>{contextName}</span>
          {group||items.length>1?' · '+items.length+' 项':''} {details?'⌃':'⌄'}
        </button>
        {related.length>0 && <small>关联 {related.length}</small>}
        {photos.button}
        <button type="button" className="branch-close" title="取消生成 (Esc)" aria-label="取消生成" onClick={cancel}>×</button>
      </div>
      {details && <div className="branch-details">
        {all.map(m=>{
          const sent=items.find(i=>i.id===m.id);
          return <label key={m.id}>
            <input type="checkbox" disabled={busy} checked={!!sent} onChange={()=>toggle(m.id)}/>
            <span><b>{related.includes(m)?'关联 · ':''}{books.some(b=>b.id===m.id)&&mode!=='notes'?books.find(b=>b.id===m.id)?.fileName+' · 查阅原文':m.label}{sent?.limited?'（节选）':''}</b>
            <small>{sent?.body??m.body}</small></span>
          </label>
        })}
      </div>}
      {adding&&<div className="branch-picker">
        <div className="branch-pick-head">
          <input type="search" autoFocus aria-label="搜索画布文稿" placeholder="搜索文档、摘录和文字框"
            value={filter} onChange={e=>setFilter(e.target.value)}
            onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();closeList()}}}/>
          <button type="button" onClick={closeList}>完成</button>
        </div>
        <div className="branch-details">
          {!matching.length&&<small>{options.length?'没有匹配的文稿':'画布上暂无其他可添加的文稿'}</small>}
          {matching.map(m=>{
            const b=byId.get(m.id);
            const kind=b?.kind==='book'?b.format.toUpperCase():b?.kind==='quote'?'摘录':b?.kind==='ai-source'?'资料':b?.kind==='image'?'图片':'文字';
            return <label key={m.id} title={m.label}>
              <input type="checkbox" checked={included.has(m.id)} onChange={()=>toggle(m.id)}/>
              <small>{kind}</small><span>{b?.kind==='book'?b.fileName:m.label}</span>
            </label>;
          })}
        </div>
      </div>}
      {hasBooks&&<ReadChoice mode={mode} busy={busy} setMode={setMode}/>}
      {photos.tray}
      <textarea ref={input} autoFocus value={prompt} readOnly={busy} rows={3} aria-label="提示词"
        placeholder="想沿着这条线继续思考什么？"
        onChange={e=>setPrompt(e.target.value)} onKeyDown={e=>{
          if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void send()}
        }}/>
      {error && <div role="alert">{error}</div>}
      {items.some(m=>m.limited&&m.original) && <small>长文本将按问题在本地查找，仅发送节选。</small>}
      <div className="branch-actions">
        <button type="button" className="branch-add" disabled={busy} title="添加画布文稿" aria-label="添加画布文稿"
          aria-expanded={adding} onClick={()=>{if(adding)closeList();else{setDetails(false);setAdding(true)}}}>＋</button>
        {config ? <div className="model-switch">
          <select aria-label="本次对话模型" disabled={busy} title={config.name+' · '+config.chatModel}
            value={JSON.stringify([config.id,config.chatModel])} onChange={e=>pick(e.target.value)}>
            {models.map(m=><option key={m.key} value={m.key}>{m.service.name} · {m.service.chatModel}</option>)}
          </select>
        </div>:<span className="branch-model">未选择模型</span>}
        {busy?<button type="button" className="branch-send" onClick={stop}>停止</button>:<>
          <button type="button" title="不用 AI，直接写入文字框" className="branch-write" onClick={()=>{writeText(draft,prompt);onClose()}}>直接写入</button>
          <button type="submit" className="branch-send" disabled={!prompt.trim()&&!photos.files.length} title="Enter 生成，Shift + Enter 换行">
            生成 ↑
          </button>
        </>}
      </div>
    </form>
  </>;
}

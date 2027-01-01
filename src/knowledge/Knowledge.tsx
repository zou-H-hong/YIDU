import {useEffect,useMemo,useRef,useState} from 'react';
import {useCanvasStore} from '../store/canvasStore';
import {openCanvas,useLibrary} from '../storage/useAutosave';
import {docText} from '../canvas/duplicate';
import {selectionPicks} from '../ai/association';
import {configure,fail,HOME,isCard,kinds,moveCards,names,normalized,notify,openHome,panel,rebuild,related,
  saveCards,startIndex,titleOf,useKB,type Row} from './library';
import {jump,referenceId} from './navigation';
import {sharedTerms} from './commands';
import './knowledge.css';

export function KnowledgeMenu({close}:{close:()=>void}){
  return <div className="kb-menu">
    <button onClick={()=>{close();void openHome().catch(fail)}}><BookIcon/>知识库</button>
    <button aria-label="知识库设置" title="知识库设置" onClick={()=>{close();panel('settings')}}>⚙</button>
  </div>;
}
export function BookIcon(){
  return <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden>
    <path d="M2 3h3q4 0 5 2 1-2 5-2h3v13h-3q-4 0-5 2-1-2-5-2H2zM10 5v13"/></svg>;
}
export function KnowledgeBar(){
  const active=useLibrary(s=>s.active);
  const entries=useLibrary(s=>s.entries);
  const back=useKB(s=>s.back);
  const group=useCanvasStore(s=>s.selection.type==='group'?s.selection.groupId:'');
  const selected=useCanvasStore(s=>s.selection.type==='block'&&s.selection.blockIds.length>0);
  const prev=entries.find(e=>!e.trashed&&e.id===back&&e.id!==active);
  const home=active===HOME;
  if(!home&&!prev)return null;
  return <div className="kb-bar">
    {prev&&<button title={'返回 '+prev.title} onClick={()=>void openCanvas(prev.id).then(()=>useKB.setState({back:undefined})).catch(fail)}>← 返回</button>}
    {home&&<>
      <button onClick={()=>panel('browse')}>搜索与筛选</button>
      <button onClick={()=>panel('organize')}>整理</button>
      {(group||selected)&&<button onClick={()=>panel('move')}>移动到…</button>}
      <button aria-label="知识库设置" onClick={()=>panel('settings')}>⚙</button>
    </>}
  </div>;
}
function Destination({value,change,move=false}:{value:string;change:(id:string)=>void;move?:boolean}){
  const entries=useLibrary(s=>s.entries),active=useLibrary(s=>s.active);
  return <label>目标画布<select aria-label="目标画布" value={value} onChange={e=>change(e.target.value)}>
    {move?<option value="">＋ 新建画布</option>:<option value={HOME}>知识库</option>}
    {entries.filter(e=>!e.trashed&&e.id!==HOME&&(!move||e.id!==active)).map(e=><option key={e.id} value={e.id}>{e.title}</option>)}
  </select></label>;
}
function Collect(){
  const initial=useKB(s=>s.items);
  const [kind,set]=useState(useKB.getState().kind);
  const [items,edit]=useState(initial);
  const [target,change]=useState(useKB.getState().destination??HOME);
  const [busy,wait]=useState(false);
  const entries=useLibrary(s=>s.entries);
  const rows=useKB(s=>s.rows);
  const duplicate=kind!=='insight'&&items.some(i=>rows.some(r=>(r.canvas===target||target===HOME&&r.moved)&&r.kind===kind&&normalized(r.text)===normalized(i.text)));
  async function save(){
    wait(true);
    try{
      await saveCards(items.map(i=>({...i,text:i.text.trim()})),kind,target);
      panel();notify(duplicate?'已匹配同名卡片，保留原有内容和位置':'已收录到'+(target===HOME?'知识库':entries.find(e=>e.id===target)?.title));
    }catch(e){fail(e)}finally{wait(false)}
  }
  return <>
    <div className="kb-tabs">{kinds.map(k=><button key={k} aria-pressed={k===kind} onClick={()=>set(k)}>{names[k]}</button>)}</div>
    <Destination value={target} change={change}/>
    <p>每项生成一张卡片，首行作为名称。{duplicate?'同名卡片仅补充出处，原文和位置保持不变。':''}</p>
    {items.map((item,i)=><div key={i} className="kb-item">
      <small>{item.ai?'AI 回答 · ':''}{item.sources[0]?.title}</small>
      <textarea aria-label={'卡片内容 '+(i+1)} value={item.text} rows={5} onChange={e=>edit(items.map((a,n)=>n===i?{...a,text:e.target.value}:a))}/>
      {item.ai&&kind==='insight'&&<small>请写下你的判断。原回答保留 AI 来源标记。</small>}
    </div>)}
    <footer><button disabled={busy||items.some(i=>!i.text.trim())} className="kb-primary" onClick={save}>收录 {items.length} 项</button></footer>
  </>;
}
function Move(){
  const [target,change]=useState(''),[name,rename]=useState(''),[busy,wait]=useState(false);
  const entries=useLibrary(s=>s.entries);
  const st=useCanvasStore.getState();
  const picks=selectionPicks(st.selection,st.blocks);
  async function move(){
    wait(true);
    try{
      const id=await moveCards(target,name.trim());
      panel();jump({canvas:id,block:picks[0].id});notify('已移动到'+(entries.find(e=>e.id===id)?.title||name));
    }catch(e){fail(e)}finally{wait(false)}
  }
  return <>
    <Destination move value={target} change={change}/>
    {!target&&<input autoFocus aria-label="新画布名称" placeholder="新画布名称" maxLength={90} value={name} onChange={e=>rename(e.target.value)}/>}
    <p>将移动 {picks.length} 项和选中的内部连线、手绘。写入目标后，原画布上的这些内容会移除。</p>
    <div className="kb-summary">{picks.map(p=>{
      const b=st.getBlock(p.id);
      return <div key={p.id}>{b?.kind==='text'?titleOf(docText(b.doc)):'非文字内容'}</div>;
    })}</div>
    <footer><button className="kb-primary" disabled={busy||!picks.length||!target&&!name.trim()} onClick={move}>确认移动</button></footer>
  </>;
}
function Settings(){
  const {config:c,time,count,scanning}=useKB();
  const entries=useLibrary(s=>s.entries).filter(e=>!e.trashed&&e.id!==HOME);
  const list=c.scope==='all'?'excluded':'included';
  return <>
    <h4>自动归集</h4>
    <p>仅归集明确生成的共读卡片。个人认知由你手动收录，不会自动请求 AI。</p>
    {([['people','人物卡'],['concept','概念卡'],['link','保留新卡片来源'],['group','将新增卡片按类别归组']] as const).map(([k,label])=>
      <label key={k}>{label}<input type="checkbox" checked={c[k]} onChange={()=>configure({[k]:!c[k]})}/></label>)}
    <h4>收录范围</h4>
    <select aria-label="收录范围" value={c.scope} onChange={e=>configure({scope:e.target.value})}>
      <option value="all">全部画布，可排除</option><option value="selected">仅指定画布</option>
    </select>
    <p>{list==='excluded'?'勾选要排除的画布':'勾选要收录的画布'}。调整范围不会删除已收录的卡片。</p>
    <div className="kb-scope">{entries.map(e=><label key={e.id}>{e.title}
      <input type="checkbox" checked={c[list].includes(e.id)} onChange={ev=>configure({
        [list]:ev.target.checked?[...c[list],e.id]:c[list].filter(id=>id!==e.id),
        [list==='included'?'excluded':'included']:(list==='included'?c.excluded:c.included).filter(id=>id!==e.id)
      })}/></label>)}</div>
    <h4>共同来源连线</h4>
    <select aria-label="共同来源连线" value={c.lines} onChange={e=>configure({lines:e.target.value})}>
      <option value="selected">选中时显示</option><option value="all">始终显示</option><option value="none">隐藏</option>
    </select>
    <p>仅影响同一画布中有共同出处的卡片。手绘和人工连线始终保留。</p>
    <h4>本机索引</h4>
    <p>已索引 {count} 张来源画布 · {scanning?'正在更新':time?new Date(time).toLocaleString():'尚未更新'}</p>
    <button disabled={scanning} onClick={()=>void rebuild(true).then(()=>notify('索引已重建')).catch(fail)}>重新建立索引</button>
  </>;
}
function Organize(){
  const rows=useKB(s=>s.rows).filter(r=>r.kind);
  const selection=useCanvasStore(s=>s.selection);
  const group=useCanvasStore(s=>s.groups).find(g=>selection.type==='group'&&g.id===selection.groupId);
  const [name,rename]=useState(group?.name??'');
  const [busy,wait]=useState(false);
  const canMove=selection.type==='group'||selection.type==='block'&&selection.blockIds.length>0;
  return <>
    <p>归集新生成的人物与概念卡。保留你移动过的卡片、群组和手绘。</p>
    <button className="kb-primary" disabled={busy} onClick={async()=>{
      wait(true);
      try{await rebuild(true);notify('已检查新增卡片，原布局保留')}catch(e){fail(e)}finally{wait(false)}
    }}>整理新增卡片</button>
    <h4>查看已有卡片 · {rows.length}</h4>
    <div className="kb-list">
      <button onClick={()=>panel('browse','duplicates')}>查找同名卡片 ↗</button>
      <button onClick={()=>panel('browse','source')}>按来源文稿查看 ↗</button>
      <button onClick={()=>panel('browse','date')}>按收录时间查看 ↗</button>
    </div>
    <h4>调整布局</h4>
    {group&&<form onSubmit={e=>{
      e.preventDefault();
      useCanvasStore.setState(s=>({groups:s.groups.map(g=>g.id===group.id?{...g,name:name.trim()}:g),dirty:true}));
      panel();
    }}><input aria-label="群组名称" value={name} onChange={e=>rename(e.target.value)} maxLength={48}/><button disabled={!name.trim()}>重命名群组</button></form>}
    {!canMove&&<p>先在画布上选中卡片或群组，再移动到其他画布。</p>}
    <button disabled={!canMove} onClick={()=>panel('move')}>移动到已有或新建画布</button>
  </>;
}

function Browse(){
  const {rows,query,scanning,similar}=useKB();
  const mode=['duplicates','source','date'].includes(query)?query:'date';
  const [term,type]=useState(mode===query?'':query);
  const [kind,filter]=useState(''),[sort,order]=useState(mode),[limit,more]=useState(60);
  const active=useLibrary(s=>s.active);
  const selection=useCanvasStore(s=>s.selection);
  const picked=selection.type==='block'?selection.blockIds[0]:'';
  const [details,show]=useState(picked?'kb:'+JSON.stringify([active,picked]):'');
  const entries=useLibrary(s=>s.entries);
  const title=(id:string)=>entries.find(e=>e.id===id)?.title;
  const [source,choose]=useState('');
  const [doc,selectDoc]=useState('');
  const docs=useMemo(()=>{
    const sources=new Map<string,string>();
    for(const r of rows)if(r.kind)for(const s of r.sources){
      if(!source||source===s.canvas)sources.set(JSON.stringify([s.canvas,s.block]),s.title+' · '+s.label);
    }
    return [...sources.entries()];
  },[rows,source]);
  const filtered=useMemo(()=>{
    const q=term.trim().toLowerCase();
    const key=(r:Row)=>r.kind+normalized(r.text);
    const seen=new Set<string>(),dupes=new Set<string>();
    if(sort==='duplicates')for(const r of rows)if(r.kind){if(seen.has(key(r)))dupes.add(key(r));seen.add(key(r))}
    const scores=new Map<Row,number>();
    if(similar){
      const terms=sharedTerms(similar);
      for(const r of rows){
        if(r.text.trim()===similar.trim())continue;
        const words=sharedTerms(r.text);
        let hits=0;
        for(const w of terms)if(words.has(w))hits++;
        if(hits)scores.set(r,hits/Math.sqrt(words.size));
      }
    }
    const list=rows.filter(r=>(!similar||scores.has(r))&&(kind==='raw'?!r.kind:kind?r.kind===kind:!!r.kind||!!similar)&&
      (!doc||r.sources.some(s=>JSON.stringify([s.canvas,s.block])===doc))&&
      (!source||r.sources.some(s=>s.canvas===source))&&
      (!q||[r.text,r.title,...r.sources.flatMap(s=>[s.title,s.label])].join(' ').toLowerCase().includes(q))&&
      (sort!=='duplicates'||dupes.has(key(r))));
    if(similar)return list.sort((a,b)=>scores.get(b)!-scores.get(a)!);
    if(q&&sort==='date'){
      const rank=(r:Row)=>titleOf(r.text).toLowerCase()===q?3:r.text.toLowerCase().includes(q)?2:1;
      return list.sort((a,b)=>rank(b)-rank(a)||b.date-a.date);
    }
    return list.sort((a,b)=>a.block===picked?-1:b.block===picked?1:sort==='source'?
      (a.sources[0]?.title??'').localeCompare(b.sources[0]?.title??'','zh'):sort==='duplicates'?key(a).localeCompare(key(b)):b.date-a.date);
  },[term,rows,sort,source,doc,kind,picked,similar]);
  function cite(r:Row){
    panel();
    window.dispatchEvent(new Event('knowledge-show-chat'));
    window.dispatchEvent(new CustomEvent('knowledge-cite',{detail:referenceId(r)}));
  }
  return <>
    <div className="kb-tools">
      <input autoFocus aria-label="搜索知识库" type="search" placeholder="搜索名称、内容或出处" value={term} onChange={e=>type(e.target.value)}/>
      <div className="kb-tabs">{[['','全部'],...Object.entries(names),['raw','原材料']].map(([k,n])=>
        <button key={k} aria-pressed={kind===k} onClick={()=>{filter(k);selectDoc('');if(k==='raw'){order('date');choose('')}}}>{n}</button>)}</div>
      {similar?<label><small>按共同词组匹配 · {filtered.length} 项</small>
        <button onClick={()=>useKB.setState({similar:undefined})}>清除对照</button></label>:
      <label><small>{filtered.length} 项</small><select aria-label="排序和查重" value={sort} onChange={e=>{order(e.target.value);choose('');selectDoc('')}}>
        <option value="date">最近收录</option><option value="source">来源画布</option>
        {kind!=='raw'&&<option value="duplicates">仅看同名</option>}
      </select></label>}
      {sort==='source'&&<select aria-label="来源画布" value={source} onChange={e=>{choose(e.target.value);selectDoc('')}}>
        <option value="">全部来源</option>{entries.filter(e=>!e.trashed).map(e=><option key={e.id} value={e.id}>{e.title}</option>)}
      </select>}
      {sort==='source'&&kind!=='raw'&&<select aria-label="来源文稿" value={doc} onChange={e=>selectDoc(e.target.value)}>
        <option value="">全部文稿与笔记</option>{docs.map(([key,name])=><option key={key} value={key}>{name}</option>)}
      </select>}
    </div>
    {kind==='raw'&&<p>查找本机笔记、摘录、共读回答、文稿标题和标注。长文本只索引前 12000 字。</p>}
    {!filtered.length&&<p className="kb-empty">{scanning?'正在整理索引…':term||source||sort==='duplicates'?'没有匹配的内容':'暂无卡片。选中文字或卡片，点「收入知识库」。'}</p>}
    {filtered.slice(0,limit).map(r=>{
      const expanded=details===referenceId(r);
      const relatedRows=expanded?rows.filter(o=>o.kind&&related(r,o)):[];
      return <article key={referenceId(r)}>
        <small>{r.kind?names[r.kind]:'原材料'} · {r.ai?'AI · ':''}{r.title} · {new Date(r.date).toLocaleDateString()}</small>
        <button className="kb-title" aria-expanded={expanded} onClick={()=>show(expanded?'':referenceId(r))}>{titleOf(r.text)}</button>
        {expanded&&<>
          {r.text!==titleOf(r.text)&&<div className="kb-body">{r.text}</div>}
          {r.kind&&r.sources.map((s,i)=><button key={i} className="kb-source" onClick={()=>jump(s)}>
            ↗ {title(s.canvas)??s.title} · {s.excerpt?.text??s.label}</button>)}
          {!!relatedRows.length&&<details><summary>共同来源 · {relatedRows.length}</summary>
            {relatedRows.map(o=><button key={referenceId(o)} className="kb-source" onClick={()=>jump(o)}>{titleOf(o.text)} ↗</button>)}</details>}
        </>}
        <div className="kb-row">
          <button onClick={()=>jump(r)}>定位 ↗</button>
          <button onClick={()=>cite(r)}>引用到提问</button>
          {!r.kind&&<button onClick={()=>useKB.setState({panel:'collect',items:[r],kind:'concept',destination:HOME})}>收录</button>}
        </div>
      </article>;
    })}
    {filtered.length>limit&&<button onClick={()=>more(limit+60)}>查看更多</button>}
    <footer>
      <button onClick={()=>panel('settings')}>设置</button>
      <button className="kb-primary" onClick={()=>void openHome().catch(fail)}>打开知识画布 ↗</button>
    </footer>
  </>;
}
const labels={browse:'知识库',organize:'整理知识库',settings:'知识库设置',collect:'收入知识库',move:'移动到其他画布'};
export function KnowledgeHub(){
  const view=useKB(s=>s.panel);
  const notice=useKB(s=>s.notice);
  const home=useLibrary(s=>s.active===HOME);
  const empty=useCanvasStore(s=>!s.blocks.length&&!s.icons.length&&!s.edges.length);
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(startIndex,[]);
  useEffect(()=>{
    const el=ref.current;
    if(view){el?.showModal();if(el)el.scrollTop=0}
    else el?.close();
  },[view]);
  useEffect(()=>{
    if(view==='browse'||view==='settings')void rebuild().catch(fail);
  },[view]);
  return <>
    {home&&empty&&!view&&<div className="kb-welcome">
      <BookIcon/><strong>知识库</strong>
      <p>共读生成的人物卡和概念卡会在这里分组。<br/>选中笔记，点「收入知识库」就能留下自己的判断。</p>
      <button onClick={()=>panel('browse')}>浏览已有内容</button>
    </div>}
    <dialog ref={ref} aria-label={view?labels[view]:undefined} className={'kb-panel '+(view==='browse'?'kb-side':'')}
      onKeyDown={e=>e.stopPropagation()} onCancel={()=>panel()} onClick={e=>{if(e.target===ref.current)panel()}}>
      {view&&<section key={view}>
        <header><BookIcon/><strong>{labels[view]}</strong><button aria-label="关闭知识库面板" onClick={()=>panel()}>×</button></header>
        {notice&&<div role="status" className="kb-note">{notice}</div>}
        {view==='browse'?<Browse/>:view==='settings'?<Settings/>:view==='collect'?<Collect/>:view==='move'?<Move/>:<Organize/>}
      </section>}
    </dialog>
    {!view&&notice&&<div role="status" className="kb-toast">{notice}</div>}
  </>;
}
export function KnowledgeLinks(){
  const mode=useKB(s=>s.config.lines);
  const selection=useCanvasStore(s=>s.selection);
  const blocks=useCanvasStore(s=>s.blocks);
  const cards=useMemo(()=>blocks.filter(isCard),[blocks]);
  if(!cards.length||mode==='none'||mode==='selected'&&selection.type!=='block')return null;
  const buckets=new Map<string,typeof cards>();
  for(const b of cards)for(const s of b.knowledge.sources){
    const key=JSON.stringify([s.canvas,s.block]);
    const members=buckets.get(key)??[];
    members.push(b);buckets.set(key,members);
  }
  const paths=new Set<string>();
  for(const members of buckets.values()){
    const a=mode==='all'?members[0]:members.find(b=>selection.type==='block'&&selection.blockIds.includes(b.id));
    if(!a)continue;
    for(const b of members)if(b!==a)paths.add('M'+(a.pos.x+a.size.w/2)+' '+(a.pos.y+48)+' L'+(b.pos.x+b.size.w/2)+' '+(b.pos.y+48));
  }
  return paths.size?<svg className="kb-links" aria-label="共同来源关联"><path d={[...paths].join(' ')}/></svg>:null;
}

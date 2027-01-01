import {knowledgeCommand} from '../knowledge/commands';
import {notify,titleOf} from '../knowledge/library';
import {referenceRow} from '../knowledge/navigation';
import {readingRoots} from './readingGroup';
import {HeldShelf} from './HeldShelf';
import {useHeld,onHold,type Picked} from './holding';
import {visionEnabled} from './services';
import {associatePrompt,anotherPrompt,associationContext,associationInstructions} from './association';
import {useChatImages} from './ChatImages';
import {drawingRefs} from './visualContext';
import {steps,readingIntent,savesReading,VisionWarning} from './readingTools';
import {createPortal} from 'react-dom';
import {area} from '../canvas/CanvasNavigation';
import {screenToWorld} from '../canvas/coords';
import {useEffect,useMemo,useRef,useState} from 'react';
import {BookSearch,type AskBooks} from './BookSearch';
import {useGeneration} from './useGeneration';
import {ReadChoice} from './ReadChoice';
import {Progress} from './ActivityView';
import type {ReadMode} from './reading';
import {useEscape} from '../canvas/escape';
import {useCanvasStore} from '../store/canvasStore';
import type {Block,CanvasGroup,Selection} from '../store/types';
import {isAnswer,fromBlock,prepareMaterials} from './branch';
import {docText} from '../canvas/duplicate';

export function blockSummary(b: Block | undefined): string {
  if (!b) return '未知引用';
  if (b.kind === 'text') {
    return docText(b.doc).trim().slice(0, 28) || '空白文字块';
  }
  if (b.kind === 'quote') return `摘录：${b.quote.slice(0, 22)}`;
  if (b.kind === 'book') return b.fileName;
  if (b.kind === 'ai-source') return `✦ ${b.fileName}`;
  if (b.kind === 'file') return b.fileName;
  return b.kind === 'image' ? '图片块' : '视频块';
}

function selectedMaterials(selection:Selection,blocks:Block[],groups:CanvasGroup[],drawings:ReturnType<typeof drawingRefs>){
  const members=selection.type==='group'?groups.find(g=>g.id===selection.groupId):
    selection.type==='block'?selection:undefined;
  const ids=new Set(members?.blockIds);
  const visual=[...(members?.iconIds??[]),...(members?.edgeIds??[])];
  if(selection.type==='edge')visual.push(selection.edgeId);
  if(selection.type==='icon')visual.push(selection.iconId);
  const items:{id:string}[]=blocks.filter(b=>ids.has(b.id)&&['text','quote','book','ai-source','image'].includes(b.kind));
  for(const id of visual)if(drawings.has(id))items.push({id});
  return {items,skipped:ids.size+visual.length-items.length};
}

function QuoteIcon(){
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m13-5v3a2 2 0 0 1-2 2h-3"/>
    <path d="M10 8q-3 1-3 5h3v2H7v-2m10-5q-3 1-3 5h3v2h-3v-2"/>
  </svg>;
}

type Picker={sidebar:boolean;replace:boolean};
type Activate=(picker:Picker|null)=>void;

// 两份独立的草稿、引用、模型及请求。只有下一次画布框选的归属需要协调。
export function useCanvasQuestion(open:boolean,onOpenSettings:()=>void,selectTool:()=>void){
  const [picker,activate]=useState<Picker|null>(null);
  const island=useComposer(false,true,picker,activate,onOpenSettings,selectTool);
  const side=useComposer(true,open,picker,activate,onOpenSettings,selectTool);
  const active=picker?.sidebar?side:island;
  return {
    island:island.panel,model:island.model,discuss:side.discuss,diagram:island.diagram,sideDiagram:side.diagram,
    footer:<>{side.shelf}{side.panel}</>,again:side.again,busy:side.busy,prepare:side.prepare,offerBook:side.offerBook,
    forget:(id:string)=>{side.forget(id);island.forget(id)},
    picking:!!picker,include:active.include,cancelPick:active.cancelPick,
    cancel:()=>{island.cancel();side.cancel()},
  };
}

function useComposer(sidebar:boolean,visible:boolean,picker:Picker|null,activate:Activate,onOpenSettings:()=>void,selectTool:()=>void){
  const picking=picker?.sidebar===sidebar;
  const root=useRef<HTMLDivElement>(null);
  const blocks=useCanvasStore(s=>s.blocks);
  const selection=useCanvasStore(s=>s.selection);
  const groups=useCanvasStore(s=>s.groups);
  const edges=useCanvasStore(s=>s.edges);
  const icons=useCanvasStore(s=>s.icons);
  const drawings=useMemo(()=>drawingRefs(blocks,edges,icons),[blocks,edges,icons]);
  const [folded,fold]=useState(()=>!sidebar&&localStorage.getItem('text-canvas.island')==='folded');
  const [menu,showMenu]=useState(false);
  const upload=useRef<HTMLInputElement>(null);
  const [search,showSearch]=useState(false);
  const [notice,report]=useState('');
  const hasBooks=blocks.some(b=>b.kind==='book');
  const [prompt,type]=useState('');
  const consumed=useRef<Selection|null>(null);
  const [ids,attach]=useState<string[]>([]);
  const [followUp,setFollowUp]=useState(false);
  const held=useHeld();
  const [citeHeld,setCiteHeld]=useState(false);
  const citing=sidebar&&citeHeld&&held.length>0;
  useEffect(()=>{if(!held.length)setCiteHeld(false)},[held.length]);
  useEffect(()=>{
    if(sidebar)return onHold(()=>{consumed.current=useCanvasStore.getState().selection});
  },[sidebar]);
  useEffect(()=>{
    if(visible)return;
    showMenu(false);
    showSearch(false);
    if(picking)activate(null);
  },[visible,picking,activate]);
  const [mode,setMode]=useState<ReadMode>('local');
  const input=useRef<HTMLTextAreaElement|HTMLInputElement|null>(null);
  const {warning,dismiss,pending,error,setError,models,config,pick,send,stop}=useGeneration(onOpenSettings,sidebar);
  const busy=!!pending;
  const side=useCanvasStore(s=>s.sidebarAnswers);
  const count=citing?held.length:ids.length;
  const attached=ids.flatMap(id=>blocks.find(b=>b.id===id)??side.find(b=>b.id===id)??[]);
  const focus=()=>requestAnimationFrame(()=>{
    // 响应或动画帧晚到时，保留另一侧正在编辑的输入焦点。
    const active=document.activeElement;
    if(active?.closest('.dock-ai')&&!root.current?.contains(active))return;
    input.current?.focus();
  });
  const photos=useChatImages(busy,()=>{showMenu(false);showSearch(false);setError('');focus()});
  const release=()=>{if(picking)activate(null)};
  const selected=selectedMaterials(selection,blocks,groups,drawings);
  const additional=selected.items.filter(b=>!ids.includes(b.id));
  // 普通框选和「从画布选择」共用同一组引用。只在用户进入这个输入框时接收，不改另一边的草稿。
  function receive(){
    // 定位、放到画布等操作也会选中单个块，不应把它们隐式发送。
    const auto=selection.type==='block'&&(selection.fromMarquee||selected.items.length>1)
      ||selection.type==='group'&&selected.items.some(item=>drawings.has(item.id));
    if(citing||!auto||busy||consumed.current===selection||!additional.length||picking)return ids;
    consumed.current=selection;
    const next=[...new Set([...(followUp?[]:ids),...selected.items.map(m=>m.id)])];
    attach(next);setFollowUp(false);report('');setError('');
    return next;
  }
  const forget=(id:string)=>{
    if(!ids.includes(id))return;
    consumed.current=selection;
    attach(old=>old.filter(x=>x!==id));
    setFollowUp(false);report('');
  };
  const reveal=()=>{
    fold(false);
    consumed.current=selection;
    showMenu(false);showSearch(false);release();setError('');focus();
  };
  const prepare:AskBooks=(refs,query,direct=false)=>{
    if(busy){showSearch(false);report('请等待当前回答完成');return false}
    if(!direct&&prompt.trim()&&query&&query!==prompt&&!window.confirm('用新问题替换还没发送的草稿？'))return false;
    // 建议直接引用关联原书，普通追问继续使用草稿。
    const originals=savesReading(readingIntent(query))?readingRoots(refs,[...side,...blocks]).filter(b=>b.kind==='book').map(b=>b.id):[];
    const materials=[...new Set([...refs,...originals])];
    if(direct){
      void submit({refs:materials,query});
      return true;
    }
    setCiteHeld(false);attach(materials);setFollowUp(false);report('');
    if(query)type(query);
    setMode('local');
    reveal();
    return true;
  };
  useEffect(()=>{
    if(!sidebar)return;
    const cite=(event:Event)=>{
      if(busy){notify('请等待当前回答完成');return}
      const id=(event as CustomEvent<string>).detail;
      setCiteHeld(false);
      attach(old=>[...new Set([...(followUp&&!prompt.trim()?[]:old),id])]);
      setFollowUp(false);report('');reveal();
    };
    window.addEventListener('knowledge-cite',cite);
    return ()=>window.removeEventListener('knowledge-cite',cite);
  });
  function diagram(source:Selection){
    setCiteHeld(false);
    const selected=selectedMaterials(source,blocks,groups,drawings);
    if(busy){report('请等待当前回答完成');reveal();return}
    const refs=selected.items.map(item=>item.id);
    const prior=followUp&&refs.length&&!prompt.trim()?[]:ids;
    const next=[...new Set([...prior,...refs])];
    attach(next);setFollowUp(false);
    if(readingIntent(prompt)!=='diagram'){
      type(prompt.trim()?'图解 '+prompt:next.length?steps.diagram:'图解 ');
    }
    report(selected.skipped?'已跳过 '+selected.skipped+' 个暂不支持的对象':'');
    reveal();
  }
  function include(sel:Selection,replace=picking&&picker.replace){
    setCiteHeld(false);
    const {items,skipped}=selectedMaterials(sel,blocks,groups,drawings);
    const prior=replace&&items.length?[]:ids;
    const next=[...new Set([...prior,...items.map(b=>b.id)])];
    attach(next);if(items.length)setFollowUp(false);
    report(!items.length?'未选到可引用的文字、图形或文档':skipped?'已跳过 '+skipped+' 个暂不支持的对象':
      next.length===prior.length?'这些内容已在引用中':'');
    reveal();
  }
  function reference(){
    if(busy)return;
    showSearch(false);showMenu(!menu);
  }
  function pickCanvas(){
    showMenu(false);
    selectTool();showSearch(false);activate({sidebar,replace:followUp&&!prompt.trim()});report('');setError('');
    input.current?.blur();
  }
  const cancel=()=>{showMenu(false);release();showSearch(false)};
  const cancelPick=()=>{release();focus()};
  useEscape(!!picking,82,cancelPick);
  useEscape(!!picking,82,cancelPick,'other');
  useEscape(menu,86,()=>showMenu(false),sidebar?'other':'canvas');
  useEscape(search,86,()=>showSearch(false),sidebar?'other':'canvas');
  useEscape(visible&&sidebar&&busy,50,stop,'other');
  useEscape(!sidebar&&!folded&&!picking,75,()=>{
    if(!root.current?.contains(document.activeElement))return false;
    if(busy)stop();else input.current?.blur();
  });
  useEffect(()=>{
    const outside=(e:PointerEvent)=>{
      const el=e.target as Element;
      if(el.closest('.ai-settings'))return;
      if(root.current?.contains(el)&&el.closest('.reference-menu,.reference-button'))return;
      showMenu(false);
      if(root.current?.contains(el)&&el.closest('.book-search,.book-trigger'))return;
      if(picking&&el.closest('.dock-ai,.ai-sidebar')&&!root.current?.contains(el))activate(null);
      showSearch(false);
    };
    window.addEventListener('pointerdown',outside,true);
    return ()=>window.removeEventListener('pointerdown',outside,true);
  },[picking,activate]);
  async function fromShelf(refs:Picked[],custom=false,previous=''){
    if(!refs.length||picking||busy)return;
    if(!config){onOpenSettings();return}
    report('');setError('');
    try{
      const {items,images,context}=associationContext(refs,!!visionEnabled(config));
      const id=await send({items,mode:'local',prompt:custom?prompt:previous?anotherPrompt:associatePrompt,
        files:custom?photos.files:[],association:{images,custom,instruction:associationInstructions(context,previous,custom)}});
      if(id&&custom){
        setCiteHeld(false);photos.clear();type('');attach([id]);setFollowUp(true);setMode('local');
      }
    }catch(e){setError(e instanceof Error?e.message:'无法读取暂存内容')}
  }
  async function submit(step?:{refs:string[];query:string}){
    if(picking||busy)return;
    if(!step&&sidebar&&!photos.files.length&&knowledgeCommand(prompt,ids,selected.items.map(b=>b.id),report)){
      type('');return;
    }
    if(!step&&citing)return fromShelf(held,true);
    const refs=step?.refs??receive();
    if(!step&&!prompt.trim()&&!photos.files.length)return;
    const text=refs.flatMap(id=>blocks.find(b=>b.id===id)??side.find(b=>b.id===id)??[]);
    const knowledge=refs.flatMap(id=>{
      const r=referenceRow(id);
      return r?[{id,label:r.title+' · '+titleOf(r.text),body:r.text.slice(0,12000),limited:r.text.length>12000}]:[];
    });
    const items=prepareMaterials([...text.filter(b=>!drawings.has(b.id)).map(fromBlock),...knowledge,...refs.flatMap(id=>drawings.get(id)??[])]);
    if(items.length!==refs.length){report('部分引用已移除，请先移除失效引用');return}
    // 建议只发送按钮对应的材料，保留输入框内未发送的文字、图片和其他引用。
    const keepMode=!step||attached.some(b=>b.kind==='book'&&refs.includes(b.id));
    const id=await send({prompt:step?.query??prompt,items,mode:keepMode?mode:'local',files:step?[]:photos.files});
    if(id){
      if(step&&(prompt.trim()||photos.files.length||(!followUp&&ids.some(r=>!refs.includes(r)))))return;
      if(refs.includes(offered))offerBook('');
      photos.clear();type('');attach([id]);setFollowUp(true);setMode('local');report('');
      if(root.current?.contains(document.activeElement))focus();
    }
  }


  const refCount=count||(!sidebar?additional.length:0);
  const attachedNames=sidebar?'':attached.slice(0,5).map(blockSummary).join('、');
  const referenceButton=<button className="reference-button" disabled={busy} onClick={picking?cancelPick:reference}
    aria-label={picking?'取消引用选择':'引用，已添加 '+count+' 项'} aria-expanded={picking||menu} title={additional.length?'选择引用来源':attachedNames?'管理引用 · '+attachedNames:'点选、框选或查文档'}>
    {picking?'×':<QuoteIcon/>}
    {!picking&&refCount>0&&<span className="reference-count">{refCount}</span>}
  </button>;
  const chips=<div className="ai-refs">{citing?<button className="ref-chip" disabled={busy}
      onClick={()=>setCiteHeld(false)}>暂存 · {held.length} ×</button>:ids.map(id=>{
        const r=referenceRow(id);
        if(r)return <button className="ref-chip" key={id} title={r.title+' · '+r.text.slice(0,400)} disabled={busy}
          onClick={()=>forget(id)}><span className="ref-chip-text">库 · {titleOf(r.text)}</span> ×</button>;
        const b=attached.find(b=>b.id===id);
        if(!b||drawings.has(id))return <button className="ref-chip visual-chip" key={id} disabled={busy}
          title="将发送选区图像，点击移除" onClick={()=>forget(id)}>{drawings.get(id)?.label??'已移除'} ×</button>;
        const label=isAnswer(b)?(b.generation.bookmark.number?'回答 '+b.generation.bookmark.label:'侧栏回答')+' · '+b.generation.prompt:blockSummary(b);
        return <button className="ref-chip" key={b.id} disabled={busy} title={'移除引用 · '+label}
          onClick={()=>{forget(b.id);report('');if(sidebar)focus()}}>
          <span className="ref-chip-text">{label}</span> ×
        </button>;
      })}</div>;
  const [offered,offerBook]=useState('');
  const candidate=offered||(selection.type==='block'&&selection.blockIds.length===1?selection.blockIds[0]:'');
  const book=count&&!followUp?attached.find(b=>b.kind==='book'):blocks.find(b=>b.id===candidate&&b.kind==='book');
  const suggest=sidebar&&!citing&&!busy&&!picking&&!prompt.trim()&&!photos.files.length&&(!followUp||!!offered)&&book?.kind==='book'&&count<=1;
  const readChoice=!citing&&attached.some(b=>b.kind==='book')&&<ReadChoice mode={mode} busy={busy} setMode={setMode}/>;
  const field={
    'aria-label':'向 AI 提问',value:prompt,readOnly:busy,
    ref:(el:HTMLInputElement|HTMLTextAreaElement|null)=>{input.current=el},
    onChange:(e:React.ChangeEvent<HTMLTextAreaElement|HTMLInputElement>)=>type(e.target.value),
    onKeyDown:(e:React.KeyboardEvent<HTMLInputElement|HTMLTextAreaElement>)=>{
      if(e.nativeEvent.isComposing)return;
      if(e.key==='Escape')e.currentTarget.blur();
      if(e.key==='Enter'&&(!sidebar||!e.shiftKey)){e.preventDefault();void submit()}
    },
    onFocus:()=>{release();receive()},onClick:()=>{receive()},
  };
  const status=<>
    {busy&&<Progress row={pending}/>}
    {error&&<div role="alert">{error}</div>}
    {notice&&<small role="status">{notice}</small>}
  </>;
  const sources=menu&&<div className="reference-pop reference-menu" aria-label="选择引用来源">
    {!sidebar&&chips}
    {additional.length>0&&<button className="include-selected" onClick={()=>include(selection,followUp&&!prompt.trim())}>
      <i>✓</i>引用已选内容（{additional.length}）</button>}
    <button onClick={photos.choose}><i>▧</i>上传图片</button>
    <button onClick={()=>upload.current?.click()}><i>＋</i>导入文稿</button>
    <button className="book-trigger" disabled={!hasBooks} onClick={()=>{showMenu(false);showSearch(true)}}>
      <i>▤</i>画布文档</button>
    <button className="pick-canvas" onClick={pickCanvas}><i>⛶</i>从画布选择</button>
    {!sidebar&&readChoice}
  </div>;
  const composer=<div {...photos.events} className={sidebar?'ai-composer':'ai-composer inline-question'}>
    {sources}
    {sidebar&&photos.tray}
    {picking&&createPortal(<div className="pick-hint" role="status">
      <span>画布引用模式 · 点选或框选</span>
      <button onClick={cancelPick}>退出</button>
    </div>,document.body)}
    {sidebar?<>{status}
      <div className="reference-row">{referenceButton}
        <div className="reference-stack">{chips}
          {suggest&&<button type="button" className="start-guide" title={book.fileName}
            aria-label={'直接发送阅读导引 · '+book.fileName} onClick={()=>prepare([book.id],steps.guide,true)}>
            <span>{count&&!followUp?'阅读导引':'阅读导引 · '+book.fileName}</span> ↗
          </button>}
        </div>
      </div>
      {savesReading(readingIntent(prompt))&&<small role="status">发送后会在画布的共读群组中保存文稿</small>}
      <textarea {...field} rows={2} placeholder={picking?'在画布上点选或拖框':suggest?'点击导引，或直接提问':count?'想了解这些内容的什么？':'输入问题，或引用画布内容'}/>
      {readChoice}
    </>:<>
      {referenceButton}
      <input {...field} type="text" placeholder={count?'根据引用提问':'问 AI…'}/>
      {!menu&&!picking&&!search&&(busy||error||notice||photos.tray)?<div className="reference-pop">{photos.tray}{status}</div>:null}
    </>}
    <div className="composer-tools">
      {sidebar&&<button className="attach-button book-trigger" aria-label="添加引用或查文档"
        title={hasBooks?'添加文档、查看目录或搜索原文':'点选或框选画布内容'}
        disabled={busy||!!picking} aria-expanded={search}
        onClick={()=>{
          if(!hasBooks){reference();return}
          selectTool();showSearch(!search);
        }}>＋</button>}
      {photos.button}

      {config?<select className="composer-model" aria-label="本次对话模型" disabled={busy} title={config.name+' · '+config.chatModel}
        value={JSON.stringify([config.id,config.chatModel])} onChange={e=>pick(e.target.value)}>
        {models.map(m=><option key={m.key} value={m.key}>{models.some(other=>other.key!==m.key&&other.service.chatModel===m.service.chatModel)?m.service.name+' · ':''}{m.service.chatModel}</option>)}
      </select>:<button className="composer-model" onClick={onOpenSettings}>设置模型 ⌄</button>}
      {busy?<button className="composer-send" onClick={stop} title="停止生成">■</button>:
        <button className="composer-send" title={sidebar?'发送到侧栏 (Enter)':'发送并写入画布 (Enter)'} disabled={!!picking||(!prompt.trim()&&!photos.files.length)} onClick={()=>void submit()}>
          <svg width="18" height="18" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M10 16V4m-6 6 6-6 6 6"/>
          </svg>
        </button>}
    </div>
  </div>;

  const desired=408+Math.min(148,Math.max(0,prompt.length-12)*10);
  const panel=<div ref={root} className="dock-ai" style={sidebar?undefined:{'--question-width':desired+'px'} as React.CSSProperties} onPointerDown={e=>e.stopPropagation()}
    onClick={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()} onWheel={e=>e.stopPropagation()}>
    <VisionWarning message={warning} dismiss={dismiss}/>
    <input hidden type="file" multiple accept=".txt,.md,.pdf,.epub,.docx" ref={upload} onChange={e=>{
      const files=Array.from(e.target.files??[]).filter(f=>/\.(txt|md|pdf|epub|docx)$/i.test(f.name));
      e.target.value='';
      if(!files.length)return;
      const st=useCanvasStore.getState(),view=area();
      if(!st.layers.mine)st.toggleLayer('mine');
      const start=screenToWorld({x:view.x+36,y:view.y+80},st.viewport);
      const added=files.map((file,i)=>st.addBookBlock(file,file.name,{x:start.x,y:start.y+i*122}));
      setCiteHeld(false);attach([...(followUp&&!prompt.trim()?[]:ids),...added]);setFollowUp(false);report('');reveal();
    }}/>
    <BookSearch ask={prepare} expanded={search} close={()=>showSearch(false)}
      add={blockIds=>include({type:'block',blockIds})}/>
    {!sidebar&&<button className="fold-question" aria-expanded={!folded}
      title={folded?'展开 AI 提问':'收起并保留草稿'}
      onClick={()=>{
        cancel();fold(!folded);
        localStorage.setItem('text-canvas.island',folded?'open':'folded');
        if(folded)focus();
      }}>
      {folded&&<>
        <svg width="17" height="17" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
          <path d="M8 2Q9 10 16 11Q9 12 8 20Q7 12 0 11Q7 10 8 2M16 0Q16.5 3.5 20 4Q16.5 4.5 16 8Q15.5 4.5 12 4Q15.5 3.5 16 0"/>
        </svg>
        {busy?'生成中':error?'查看错误':prompt||photos.files.length?'继续编辑':'AI 提问'}
      </>}
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" aria-hidden>
        <path d={folded?'M3 10 8 5l5 5':'M3 6l5 5 5-5'}/>
      </svg>
    </button>}
    {(sidebar||!folded)&&composer}
  </div>;
  const model=config?JSON.stringify([config.id,config.chatModel]):undefined;
  const discuss=(id:string)=>prepare(followUp&&!prompt.trim()?[id]:[...ids,id],'');
  const shelf=sidebar&&held.length>0&&<HeldShelf items={held} busy={busy||picking} attached={citing}
    attach={()=>{setCiteHeld(!citing);reveal()}} associate={()=>void fromShelf(held)}/>;
  const again=(refs:Picked[],text:string)=>void fromShelf(refs,false,text);
  return {panel,shelf,again,model,discuss,prepare,diagram,offerBook,busy,include,cancel,cancelPick,forget};
}

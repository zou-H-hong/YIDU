import {useEffect,useRef,useState} from 'react';
import {useCanvasStore} from '../store/canvasStore';
import {useReaderStore} from '../reader/readerStore';
import {documentIndex,type Citation} from '../reader/libraryIndex';

export type AskBooks=(ids:string[],query:string,direct?:boolean)=>boolean;
type Result=Citation & {depth:number;score:number};
export function BookSearch({ask,expanded,close,add}:{ask:AskBooks;add:(ids:string[])=>void;expanded:boolean;close:()=>void}){
  const blocks=useCanvasStore(s=>s.blocks);
  const books=blocks.filter(b=>b.kind==='book');
  const open=useReaderStore(s=>s.openBookId);
  const selection=useCanvasStore(s=>s.selection);
  const [chosen,choose]=useState<string>();
  const [query,type]=useState('');
  const [results,show]=useState<Result[]>([]);
  const [collapsed,fold]=useState(new Set<Result>());
  const [limit,more]=useState(30);
  const [message,report]=useState('');
  const [busy,wait]=useState(false);
  const request=useRef(0);
  const preferred=books.find(b=>selection.type==='block'&&selection.blockIds.includes(b.id))?.id??open;
  const id=chosen==='*'?'*':books.find(b=>b.id===(chosen??preferred))?.id??books[0]?.id;
  const ids=books.map(b=>b.id).join('|');
  function reset(){request.current++;wait(false);report('');show([]);fold(new Set());more(30)}
  useEffect(()=>{reset();return ()=>{request.current++}},[id,ids]);
  if(!expanded||!books.length)return null;
  const scope=books.filter(b=>id==='*'||b.id===id);
  const rows=[];
  let parent:Result|undefined;
  for(const [i,hit] of results.entries()){
    if(parent&&parent.bookId===hit.bookId&&hit.depth>parent.depth)continue;
    parent=collapsed.has(hit)?hit:undefined;
    const next=results[i+1];
    const children=next?.bookId===hit.bookId&&next.depth>hit.depth;
    rows.push({hit,children,i});
    if(rows.length>limit)break;
  }
  async function lookup(toc:boolean){
    reset();
    const ticket=request.current;
    wait(true);
    const rows:Result[]=[];
    const errors:string[]=[];
    for(const book of scope){
      if(ticket!==request.current)return;
      report('正在查阅 '+book.fileName);
      try{
        const index=documentIndex(book);
        if(toc){
          for(const h of await index.ready)rows.push({...h,bookId:book.id,needle:'',excerpt:'',score:0});
        }else{
          const hits=await index.search({query:query.trim(),limit:50,exact:true});
          for(const {section,offset,needle,title,excerpt,score} of hits)
            rows.push({section,offset,needle,title,excerpt,score,depth:0,bookId:book.id});
        }
      }catch(e){errors.push(book.fileName+' · '+(e as Error).message)}
    }
    if(ticket!==request.current)return;
    wait(false);show(rows.sort((a,b)=>b.score-a.score));
    report(errors.join('　')||(!rows.length?'没有匹配的原文，试试更短的关键词。':toc?'文档目录':'相关段落 · 每本最多 50 段'));
  }
  return <section className="book-search" aria-label="查文档" onWheel={e=>e.stopPropagation()}>
    <div className="book-choice">
      <select title={id==='*'?'全部文档':scope[0]?.fileName} value={id} aria-label="查阅文档" onChange={e=>choose(e.target.value)}>
        {books.map(b=><option key={b.id} value={b.id}>{b.fileName}</option>)}
        {books.length>1&&<option value="*">全部文档（{books.length}）</option>}
      </select>
      <button onClick={()=>void lookup(true)}>目录</button>
      <button className="add-book" onClick={()=>add(scope.map(b=>b.id))}>引用</button>
    </div>
    <input autoFocus aria-label="检索原文或输入问题" placeholder="查找原文或输入问题" maxLength={100} value={query}
      onChange={e=>{reset();type(e.target.value)}}
      onKeyDown={e=>{if(e.key==='Enter'&&query.trim()&&!e.nativeEvent.isComposing)void lookup(false)}}/>
    <div className="book-actions">
      <button onClick={()=>busy?reset():void lookup(false)} disabled={!busy&&!query.trim()}>{busy?'停止':'本地搜索'}</button>
      <button className="ask-book" onClick={()=>{if(ask(scope.map(b=>b.id),query))close()}}>向文档提问 ↗</button>
    </div>
    {message&&<small role="status">{message}</small>}
    {!!results.length&&<div className="book-results">
      {rows.slice(0,limit).map(({hit,children,i})=><div className="book-result" key={i}>
        {children&&<button className="fold-chapter" aria-expanded={!collapsed.has(hit)} aria-label={'折叠或展开 '+hit.title}
          onClick={()=>{
            const next=new Set(collapsed);
            if(next.has(hit))next.delete(hit);else next.add(hit);
            fold(next);
          }}>{collapsed.has(hit)?'▸':'▾'}</button>}
        <button style={{paddingLeft:6+Math.min(5,hit.depth)*12}}
          onClick={()=>{close();useReaderStore.getState().locate({...hit})}}>
        <b>{id==='*'?books.find(b=>b.id===hit.bookId)?.fileName+' · ':''}{hit.title}</b>
        {hit.excerpt&&<span>{hit.excerpt}</span>}
        </button>
      </div>)}
      {rows.length>limit&&<button onClick={()=>more(limit+50)}>查看更多</button>}
    </div>}
  </section>;
}

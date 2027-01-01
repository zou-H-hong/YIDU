import {capture} from '../knowledge/library';
import {useCallback, useEffect, useRef, useState} from 'react';
import type {BookBlockData} from '../store/types';
import {createAnnotation,deleteAnnotation} from './annotate';
import {findAnchor} from './textAnchor';
import {hitRange} from '../canvas/search';
import {useEscape} from '../canvas/escape';
import {useReaderStore} from './readerStore';
import {hold} from '../ai/holding';

interface Surface {root:HTMLElement; section:string; label:string; clear:()=>void}
interface SelectionInfo {page:Surface; start:number; end:number; existing?:string; cfi?:string}

// EPUB 的章节和 PDF 的文字层都可能被卸载。以章节/页码及原文偏移恢复高亮。
export function usePageMarks(book:BookBlockData) {
  const current=useRef(book);
  current.current=book;
  const pages=useRef(new Map<HTMLElement,Surface>());
  const [selection,setSelection]=useState<SelectionInfo|null>(null);
  const passage=useReaderStore(s=>s.passage);
  const jump=useReaderStore(s=>s.jumpToAnnotationId);
  useEscape(!!selection,30,()=>setSelection(null),'reader');

  const paint=useCallback((page:Surface)=>{
    const {root,section}=page;
    const doc=root.ownerDocument;
    const win=doc.defaultView as (Window & typeof globalThis)|null;
    const registry=win?.CSS?.highlights;
    const text=root.textContent??'';
    page.clear();
    const annotations=current.current.annotations.filter(a=>a.locator.section===section);
    const ref=useReaderStore.getState().passage;
    const found=ref&&String(ref.section)===section?ref:null;
    if(!annotations.length&&!found)return;
    const rules=doc.createElement('style');
    const keys:string[]=[];
    if(found){
      const needle=found.needle.replace(/\n/g,root.closest('.pdf-scroll')?'':'\n');
      const start=text.startsWith(needle,found.offset)?found.offset:text.indexOf(needle);
      const range=needle&&start>=0&&hitRange({element:root,start,end:start+needle.length});
      if(range&&win&&registry){
        keys.push('reading-match');
        registry.set('reading-match',new win.Highlight(range));
        rules.textContent+='::highlight(reading-match){background:#a6dfd9a8}';
        requestAnimationFrame(()=>{
          if(!root.isConnected||useReaderStore.getState().passage!==found)return;
          const sc=root.closest('.pdf-scroll');
          if(sc)sc.scrollTop+=range.getBoundingClientRect().top-sc.getBoundingClientRect().top-sc.clientHeight*.36;
          else range.startContainer.parentElement?.scrollIntoView({block:'center',inline:'nearest'});
        });
      }
    }
    for(const a of annotations) {
      const start=a.locator.start;
      const pos=start!=null && text.startsWith(a.anchor.exact,start)
        ? {start,end:start+a.anchor.exact.length} : findAnchor(text,a.anchor);
      const range=pos && hitRange({element:root,...pos});
      if(!range)continue;
      if(win && registry) {
        const key='book-'+a.id.replace(/[^a-zA-Z0-9_-]/g,'');
        keys.push(key);
        registry.set(key,new win.Highlight(range));
        rules.textContent+=`::highlight(${key}){background-color:#f9cf485c}`;
      }
      if(useReaderStore.getState().jumpToAnnotationId===a.id){
        const container=root.closest('.pdf-scroll');
        if(container){
          const y=range.getBoundingClientRect().top-container.getBoundingClientRect().top;
          container.scrollTop+=y-container.clientHeight*.36;
        }
        useReaderStore.getState().jumpToAnnotation(null);
      }
    }
    doc.head.appendChild(rules);
    page.clear=()=>{keys.forEach(k=>registry?.delete(k));rules.remove()};
  },[]);

  useEffect(()=>{pages.current.forEach(paint)},[book.annotations,jump,passage,paint]);

  const register=useCallback((root:HTMLElement,section:string,label:string,toCfi?:(range:Range)=>string)=>{
    const page:Surface={root,section,label,clear:()=>{}};
    pages.current.set(root,page);
    const select=()=>{
      const sel=root.ownerDocument.getSelection();
      if(!sel?.rangeCount||sel.isCollapsed) {setSelection(null);return}
      const r=sel.getRangeAt(0);
      if(!root.contains(r.commonAncestorContainer))return;
      const before=root.ownerDocument.createRange();
      before.selectNodeContents(root);
      before.setEnd(r.startContainer,r.startOffset);
      const start=before.toString().length;
      const end=start+r.toString().length;
      if(!r.toString().trim())return;
      const existing=current.current.annotations.find(a=>a.locator.section===section&&
        a.locator.start!=null && a.locator.start<end && a.locator.start+a.anchor.exact.length>start);
      setSelection({page,start,end,existing:existing?.id,cfi:toCfi?.(r)});
    };
    const clearSelection=(event:KeyboardEvent)=>{
      if(event.key!=='Escape' || event.isComposing)return;
      root.ownerDocument.getSelection()?.removeAllRanges();
      setSelection(null);
    };
    if(root.ownerDocument!==document)root.ownerDocument.addEventListener('keydown',clearSelection);
    root.addEventListener('mouseup',select);
    paint(page);
    return ()=>{
      pages.current.delete(root);
      page.clear();
      root.ownerDocument.removeEventListener('keydown',clearSelection);
      root.removeEventListener('mouseup',select);
      setSelection(prev=>prev?.page===page?null:prev);
    };
  },[paint]);

  const apply=()=>{
    if(!selection)return;
    const {start,end,page,existing}=selection;
    if(existing)deleteAnnotation(book,existing);
    else createAnnotation(book,page.root.textContent??'',{start,end},'highlight','#fff3b0',
      {section:page.section,pageLabel:page.label,start,cfi:selection.cfi});
    page.root.ownerDocument.getSelection()?.removeAllRanges();
    setSelection(null);
  };
  const actions=selection && <div className="page-actions" onMouseDown={e=>e.preventDefault()}>
    <button className="page-highlight" onClick={apply}>
    {selection.existing?'取消高亮':'高亮并生成引文卡'}
    </button>
    <button className="reader-hold" onClick={()=>{
      const {page,start:from,end:to}=selection;
      hold([{id:book.id,excerpt:{from,to,section:Number(page.section),text:(page.root.textContent??'').slice(from,to)}}]);
      page.root.ownerDocument.getSelection()?.removeAllRanges();
      setSelection(null);
    }}>暂存</button>
    <button title="收入知识库" onClick={()=>{
      const {page,start:from,end:to}=selection;
      capture([{id:book.id,excerpt:{from,to,section:Number(page.section),text:(page.root.textContent??'').slice(from,to)}}]);
      page.root.ownerDocument.getSelection()?.removeAllRanges();
      setSelection(null);
    }}>收录</button>
  </div>;
  return {register,actions};
}

import {webBlob,downloadWeb,type Clip} from './webPreview';
import {useEffect,useRef,useState} from 'react';
import {create} from 'zustand';
import {area} from '../canvas/CanvasNavigation';
import {centerOf,focusAt,screenToWorld,worldToScreen} from '../canvas/coords';
import {textDoc} from '../canvas/duplicate';
import {useCanvasStore} from '../store/canvasStore';
import {useLibrary} from '../storage/useAutosave';
import type {Vec2} from '../store/types';

type Draft={clip?:Clip;url?:string;file?:File;pos?:Vec2};
const useImport=create<{draft?:Draft}>(()=>({}));
function bookmark(url:string,pos?:Vec2,clip?:Clip){
  const u=new URL(url);
  if(!/^https?:$/.test(u.protocol)||u.username||u.password)throw Error('请输入不含账号密码的 HTTP 或 HTTPS 网址');
  const st=useCanvasStore.getState();
  const previous=st.blocks.find(b=>b.kind==='book'&&b.web?.url===u.href);
  if(previous?.kind==='book'){
    if(!st.layers.mine)st.toggleLayer('mine');
    st.setSelection({type:'block',blockIds:[previous.id]});
    const view=area(),vp=st.viewport;
    const middle={x:previous.pos.x+previous.size.w/2,y:previous.pos.y+50};
    const p=worldToScreen(middle,vp);
    if(p.x<view.x||p.x>view.x+view.w||p.y<view.y||p.y>view.y+view.h)
      st.setViewport(focusAt(view,middle,vp.zoom));
    void downloadWeb(previous,clip);
    return;
  }
  const web={url:u.href,missed:0,savedAt:0,linkOnly:true};
  const blob=webBlob({...web,text:u.href,title:u.hostname,pictures:{}});
  if(!st.layers.mine)st.toggleLayer('mine');
  const id=st.addBookBlock(blob,u.hostname+ (u.pathname==='/'?'':u.pathname),pos??screenToWorld(centerOf(area()),st.viewport),web);
  st.setSelection({type:'block',blockIds:[id]});
  const book=st.getBlock(id);
  if(book?.kind==='book')void downloadWeb(book,clip);
}
export function openWeb(draft:Draft={}){
  if(draft.url){
    try{bookmark(draft.url,draft.pos,draft.clip);return}
    catch{
      const st=useCanvasStore.getState();
      const id=st.addTextBlock(draft.pos??screenToWorld(centerOf(area()),st.viewport),textDoc(draft.url));
      st.setSelection({type:'block',blockIds:[id]});
      return;
    }
  }
  useImport.setState({draft});
}
function close(){useImport.setState({draft:undefined})}

export function WebImport(){
  const draft=useImport(s=>s.draft);
  return draft?<Dialog draft={draft}/>:null;
}

function Dialog({draft}:{draft:Draft}){
  const modal=useRef<HTMLDialogElement>(null);
  const [url,setUrl]=useState(draft.url??'');
  const [manual,setManual]=useState('');
  const [file,setFile]=useState<File|null>(draft.file??null);
  const [status,progress]=useState('');
  const [error,report]=useState('');
  const request=useRef<AbortController|null>(null);
  useEffect(()=>{
    modal.current?.showModal();
    return ()=>{request.current?.abort()};
  },[]);
  const cancel=()=>{request.current?.abort();close()};
  const pos=()=>draft.pos??screenToWorld(centerOf(area()),useCanvasStore.getState().viewport);
  const finish=(id:string)=>{
    const st=useCanvasStore.getState();
    if(!st.layers.mine)st.toggleLayer('mine');
    st.setSelection({type:'block',blockIds:[id]});
    close();
  };
  async function save(){
    if(request.current||useLibrary.getState().busy)return;
    if(!file&&!manual.trim()){
      try{bookmark(url.trim(),pos());close()}catch{report('请检查网址格式')}
      return;
    }
    const canvas=useLibrary.getState().active;
    const ctrl=new AbortController();
    request.current=ctrl;report('');progress('正在准备…');
    try{
      const {captureWeb}=await import('./webArticle');
      ctrl.signal.throwIfAborted();
      const article=await captureWeb(url.trim(),file,manual.trim(),ctrl.signal,progress);
      ctrl.signal.throwIfAborted();
      if(useLibrary.getState().busy||canvas!==useLibrary.getState().active)return;
      const blob=new Blob([JSON.stringify(article)],{type:'application/x-canvas-web+json'});
      const id=useCanvasStore.getState().addBookBlock(blob,article.title,pos(),{url:article.url,missed:article.missed,savedAt:article.savedAt});
      finish(id);
    }catch(e){
      if(!ctrl.signal.aborted)report((e instanceof Error?e.message:'读取失败')+'。可粘贴正文，或导入浏览器保存的 HTML。');
    }finally{request.current=null;progress('')}
  }
  return <dialog className="web-import" onKeyDown={e=>e.stopPropagation()} ref={modal} onCancel={e=>{e.preventDefault();cancel()}} aria-label="保存网页">
    <form onSubmit={e=>{e.preventDefault();void save()}}>
      <header>保存网页<button type="button" title="关闭" onClick={cancel}>×</button></header>
      <label>原网址<input type="url" placeholder="https://…" value={url} autoFocus onChange={e=>setUrl(e.target.value)} disabled={!!status}/></label>
      <p>自动保存公开网页的正文与图片。读取失败时保留网址。</p>
      <details open={!!file||!!error||!!manual}>
        <summary>从本地 HTML 或粘贴的正文保存</summary>
        <label>本地 HTML<input type="file" accept=".html,.htm" disabled={!!status||!!manual} onChange={e=>setFile(e.target.files?.[0]??null)}/></label>
        {file&&<button type="button" disabled={!!status} onClick={e=>{
          setFile(null);const field=e.currentTarget.form?.querySelector<HTMLInputElement>('input[type=file]');if(field)field.value='';
        }}>{file.name} ×</button>}
        <textarea disabled={!!status||!!file} rows={4} aria-label="网页正文" placeholder="粘贴正文，首行作为标题" onPaste={e=>{
          const html=e.clipboardData.getData('text/html');
          if(html&&/<img\b/i.test(html)){
            e.preventDefault();setManual('');setFile(new File([html],'粘贴的图文.html',{type:'text/html'}));
          }
        }} value={manual} onChange={e=>setManual(e.target.value)}/>
        <p>本地导入只读取已嵌入的图片。原网址可留空。</p>
      </details>
      {error&&<div role="alert">{error}</div>}
      <footer>{status?<><span role="status">{status}</span><button type="button" onClick={cancel}>停止</button></>:<>
        {url.trim()&&<button type="button" onClick={()=>finish(useCanvasStore.getState().addTextBlock(pos(),textDoc(url.trim())))}>仅粘贴网址</button>}
        <button type="submit" disabled={!url.trim()&&!file&&!manual.trim()}>{file||manual.trim()?'保存到画布':'保存网页'}</button>
      </>}</footer>
    </form>
  </dialog>;
}

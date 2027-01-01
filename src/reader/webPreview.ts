import {create} from 'zustand';
import {assetStore} from '../assets/assetStore';
import {useCanvasStore} from '../store/canvasStore';
import type {BookBlockData} from '../store/types';
import type {WebArticle} from './webArticle';

export const webBlob=(article:WebArticle)=>new Blob([JSON.stringify(article)],{type:'application/x-canvas-web+json'});
type Preview={id:string;path:string;title?:string;blob?:Blob;ctrl:AbortController};
export const usePreview=create<{jobs:Map<string,Preview>}>(()=>({jobs:new Map()}));
function change(id:string,item?:Preview){
  const jobs=new Map(usePreview.getState().jobs);
  if(item)jobs.set(id,item);else jobs.delete(id);
  usePreview.setState({jobs});
}
useCanvasStore.subscribe((s,prev)=>{
  if(s.blocks===prev.blocks)return;
  for(const [id,job] of usePreview.getState().jobs){
    const b=s.getBlock(id);
    if(b?.kind!=='book'||b.assetRef.path!==job.path){
      job.ctrl.abort();change(id);
    }
  }
});
export function readingBlob(book:BookBlockData){
  if(book.web?.linkOnly)return usePreview.getState().jobs.get(book.id)?.blob;
  return assetStore.get(book.assetRef.path);
}

export type Clip={html?:string;text?:string;images?:File[]};
// 先落网址，正文就绪就可读。图片处理完后使用新附件路径一次性替换，保留原卡片 ID。
export async function downloadWeb(book:BookBlockData,clip:Clip={}){
  if(!book.web?.linkOnly||usePreview.getState().jobs.has(book.id))return;
  const id=book.id,path=book.assetRef.path,url=book.web.url;
  const ctrl=new AbortController(),signal=ctrl.signal;
  change(id,{id,path,ctrl});
  try{
    const {prepareWeb,savePictures,fromClipboard}=await import('./webArticle');
    signal.throwIfAborted();
    const prepared=await prepareWeb(url,null,'',signal,()=>{}).catch(()=>{
      signal.throwIfAborted();
      return fromClipboard(url,clip,signal);
    });
    signal.throwIfAborted();
    change(id,{id,path,ctrl,title:prepared.article.title,blob:webBlob(prepared.article)});
    const article=await savePictures(prepared,signal,()=>{});
    signal.throwIfAborted();
    const st=useCanvasStore.getState(),current=st.getBlock(id);
    if(current?.kind!=='book'||current.assetRef.path!==path)return;
    const local=assetStore.makePath('web.json');
    assetStore.put(local,webBlob(article));
    st.updateBlock(id,{fileName:article.title,assetRef:{...current.assetRef,path:local},
      web:{url,missed:article.missed,savedAt:article.savedAt}});
  }catch{/* 保留网址，卡片角标可重试 */}
  finally{if(usePreview.getState().jobs.get(id)?.ctrl===ctrl)change(id)}
}

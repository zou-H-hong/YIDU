import {useEffect,useRef,useState} from 'react';
import {assetStore} from '../assets/assetStore';

export type QuestionImage={path:string;name:string};
const accepted='image/png,image/jpeg,image/webp,image/gif,image/avif';
export function storeImages(files:File[]){
  return files.map(file=>{
    const path=assetStore.makePath(file.type.split('/')[1]);
    assetStore.put(path,file);
    return {name:file.name,path};
  });
}

// 原图留在本地，发送时按比例缩小，并统一成模型接口能读取的 PNG。
export async function imageForModel(file:File){
  let bitmap:ImageBitmap;
  try{bitmap=await createImageBitmap(file)}catch{throw Error('无法读取图片「'+file.name+'」，请移除或更换图片。')}
  try{
    const scale=Math.min(1,1800/Math.max(bitmap.width,bitmap.height));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(bitmap.width*scale));
    canvas.height=Math.max(1,Math.round(bitmap.height*scale));
    const ctx=canvas.getContext('2d');
    if(!ctx)throw Error('图片处理失败');
    ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    return canvas.toDataURL('image/png');
  }finally{bitmap.close()}
}

function Thumbnail({file,remove,busy}:{file:File;remove:()=>void;busy:boolean}){
  const [src,setSrc]=useState('');
  useEffect(()=>{
    const url=URL.createObjectURL(file);
    setSrc(url);
    return ()=>URL.revokeObjectURL(url);
  },[file]);
  return <span className="photo-chip" title={file.name}>
    {src&&<img src={src} alt={file.name}/>}
    <button type="button" disabled={busy} aria-label={'移除图片 '+file.name} onClick={remove}>×</button>
  </span>;
}

export function SentImages({images}:{images?:QuestionImage[]}){
  const modal=useRef<HTMLDialogElement>(null);
  const [zoom,setZoom]=useState('');
  if(!images?.length)return null;
  return <div className="sent-images">
    {images.map(image=>{
      const src=assetStore.url(image.path);
      return src?<button key={image.path} title={'查看图片 · '+image.name} onClick={()=>{setZoom(src);modal.current?.showModal()}}>
        <img src={src} alt={image.name}/>
      </button>:null;
    })}
    <dialog className="sent-image-preview" ref={modal} aria-label="查看提问图片" onClick={()=>modal.current?.close()}
      onKeyDown={e=>e.stopPropagation()}>{zoom&&<img src={zoom} alt="提问图片"/>}<button title="关闭预览">×</button></dialog>
  </div>;
}

export function useChatImages(busy:boolean,onAdd:()=>void){
  const picker=useRef<HTMLInputElement>(null);
  const [files,setFiles]=useState<File[]>([]);
  const [error,report]=useState('');
  function add(list:FileList){
    if(busy||!list.length)return;
    const chosen=Array.from(list).filter(f=>accepted.split(',').includes(f.type));
    report(chosen.length<list.length?'仅支持 PNG、JPEG、WebP、GIF 和 AVIF 图片。':'');
    if(chosen.length){setFiles(old=>[...old,...chosen]);onAdd()}
  }
  const events={
    onPaste:(e:React.ClipboardEvent)=>{
      if(!e.clipboardData.files.length)return;
      e.preventDefault();e.stopPropagation();add(e.clipboardData.files);
    },
    onDragOver:(e:React.DragEvent)=>{
      if(!e.dataTransfer.types.includes('Files'))return;
      e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='copy';
    },
    onDrop:(e:React.DragEvent)=>{
      if(!e.dataTransfer.files.length)return;
      e.preventDefault();e.stopPropagation();add(e.dataTransfer.files);
    },
  };
  const choose=()=>picker.current?.click();
  const button=<>
    <input hidden className="photo-input" type="file" accept={accepted} multiple ref={picker} disabled={busy}
      onChange={e=>{if(e.currentTarget.files)add(e.currentTarget.files);e.currentTarget.value=''}}/>
    <button type="button" className="photo-button" aria-label="上传图片" title="上传图片，也可以粘贴或拖入" onClick={choose} disabled={busy}>
      <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <rect x="2" y="3" width="16" height="14" rx="3"/><circle cx="7" cy="8" r="1.4"/><path d="m3 15 4-4 3 3 4-5 4 5"/>
      </svg>
    </button>
  </>;
  const tray=(files.length>0||error)&&<div className="photo-tray">
    {files.map((file,i)=><Thumbnail key={i} file={file} busy={busy} remove={()=>setFiles(old=>old.filter((_,j)=>j!==i))}/>)}
    {error&&<small role="alert">{error}</small>}
  </div>;
  return {button,events,files,tray,choose,clear:()=>{setFiles([]);report('')}};
}

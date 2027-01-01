import {KnowledgeMenu} from '../knowledge/Knowledge';
import {openExample} from './example';
import {HOME} from '../knowledge/library';
import { useEffect, useRef, useState } from 'react';
import { useEscape } from '../canvas/escape';
import { useCanvasStore } from '../store/canvasStore';
import { decodePortable } from './fallbackAdapter';
import { folderFiles, pickFolder, previousFolder, readFromFolder, supportsFsAccess } from './fsAdapter';
import { idbGet } from './idb';
import { blobKey, listEntries, recentFirst, type Entry } from './library';
import { useLibrary, useAutosave, saveNow, createCanvas, openCanvas, renameCanvas, duplicateCanvas,
  trashCanvas, exportCanvas, connectFolder, disconnectFolder, errorText } from './useAutosave';

const statusText={idle:'本机自动保存',dirty:'正在写入本机',saving:'正在写入本机',saved:'已保存到本机',error:'保存失败'};
type View='recent'|'all'|'trash'|'settings'|'files';
type Row=Pick<Entry,'id'|'title'|'image'|'preview'|'updatedAt'|'trashed'>;

function Cover({row}:{row:Row}){
  const [url,setUrl]=useState('');
  useEffect(()=>{
    setUrl('');
    if(!row.image)return;
    let active=true,objectUrl='';
    void idbGet<Blob>(blobKey(row.id,row.image)).then(blob=>{
      if(active && blob){
        objectUrl=URL.createObjectURL(blob);
        setUrl(objectUrl);
      }
    }).catch(()=>{});
    return ()=>{active=false;if(objectUrl)URL.revokeObjectURL(objectUrl)};
  },[row.id,row.image]);
  const hue=Array.from(row.id).reduce((n,c)=>n+c.charCodeAt(0)*7,0)%360;
  return <span className="file-cover" style={{backgroundColor:`hsl(${hue} 24% 89%)`}} aria-hidden="true">
    {url?<img src={url} loading="lazy" alt=""/>:Array.from(row.preview||row.title).slice(0,2).join('')}
  </span>;
}

export function StorageBar(){
  useAutosave();
  const library=useLibrary();
  const {active,entries,ready,busy,folder,status,warning,error}=library;
  const title=useCanvasStore(s=>s.title);
  const [open,setOpen]=useState(false);
  const [view,setView]=useState<View>('recent');
  const [query,setQuery]=useState('');
  const [action,setAction]=useState('');
  const [rename,setRename]=useState('');
  const [name,setName]=useState('');
  const [message,setMessage]=useState('');
  const [directory,setDirectory]=useState<FileSystemDirectoryHandle>();
  const [files,setFiles]=useState<string[]>([]);
  const root=useRef<HTMLDivElement>(null);
  const input=useRef<HTMLInputElement>(null);

  function go(page:View){
    setView(page);setAction('');setRename('');setMessage('');setQuery('');
  }
  function close(){setOpen(false);go('recent')}
  useEscape(open,90,()=>{
    if(rename)setRename('');
    else if(action)setAction('');
    else if(view!=='recent')go('recent');
    else close();
  });
  useEffect(()=>{
    if(!open)return;
    const outside=(event:PointerEvent)=>{if(!root.current?.contains(event.target as Node))close()};
    document.addEventListener('pointerdown',outside,true);
    void listEntries().then(items=>useLibrary.setState({entries:items.sort(recentFirst)})).catch(()=>{});
    return ()=>document.removeEventListener('pointerdown',outside,true);
  },[open]);
  useEffect(()=>{
    const find=(e:KeyboardEvent)=>{
      if(!(e.ctrlKey||e.metaKey)||e.key.toLowerCase()!=='f'||e.isComposing||e.defaultPrevented)return;
      if((e.target as Element).closest('.reader-panel,.ai-settings,.ai-sidebar'))return;
      e.preventDefault();setOpen(true);go('all');
      requestAnimationFrame(()=>root.current?.querySelector<HTMLInputElement>('[aria-label="查找画布"]')?.focus());
    };
    window.addEventListener('keydown',find);
    return ()=>window.removeEventListener('keydown',find);
  },[]);
  async function run(task:()=>Promise<void>,dismiss=true){
    setMessage('');
    try {await task();setAction('');setRename('');if(dismiss)close()}
    catch(e){if((e as Error).name!=='AbortError')setMessage(errorText(e))}
  }
  async function browse(){
    const dir=await pickFolder();
    const names=await folderFiles(dir);
    if(names.length===0){await connectFolder(dir);close();return}
    if(names.length===1){await createCanvas(await readFromFolder(dir,names[0]));close();return}
    setDirectory(dir);setFiles(names);go('files');
  }

  const current:Row=entries.find(e=>e.id===active)??{id:active,title,preview:'',updatedAt:''};
  const rows=view==='trash'?entries.filter(e=>e.trashed):
    [current,...entries.filter(e=>!e.trashed&&e.id!==active)];
  const visible=view==='recent'?rows.filter(e=>e.id!==HOME).slice(0,6):rows.filter(e=>e.title.toLowerCase().includes(query.toLowerCase().trim()));
  const heading={recent:'画布',all:'全部画布',trash:'回收站',settings:'本地保存',files:'选择画布'}[view];
  const fs=supportsFsAccess();

  return <div className="top-menu-wrap file-library" ref={root}>
    <button className={`tool-btn library-trigger${open?' is-active':''}`} disabled={!ready||busy}
      title={title+' · 文件管理'} aria-label="文件管理" aria-expanded={open} onClick={()=>open?close():setOpen(true)}>
      <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        <path d="M2 5a1.5 1.5 0 0 1 1.5-1.5H8l2 2h6.5A1.5 1.5 0 0 1 18 7v8a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 2 15Z M2 8h16"/>
      </svg>
      <span>{title}</span>⌄
    </button>
    <button className={`save-status is-${warning?'error':status}`}
      title={error||warning||statusText[status]+(folder?' · '+folder:'')+' · 保存设置'}
      aria-label={error||warning||statusText[status]}
      onClick={()=>{setOpen(true);go('settings')}}/>
    <input hidden ref={input} type="file" accept=".zip,.json,application/zip,application/json" onChange={e=>{
      const file=e.target.files?.[0];e.target.value='';
      if(file)void run(async()=>createCanvas(await decodePortable(file)));
    }}/>
    {open && <div className="top-menu-pop library-panel" onClick={e=>e.stopPropagation()}>
      <div className="library-head">
        {view!=='recent'&&<button className="lib-small" title="返回" onClick={()=>go('recent')}>‹</button>}
        <strong>{heading}</strong>
        {view==='recent' && <button className="lib-small" title="查找画布 (Ctrl+F)" aria-label="查找文件" onClick={()=>go('all')}>
          <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <circle cx="8" cy="8" r="5.6"/><path d="M12 12l5 5"/>
          </svg>
        </button>}
        {view==='recent' && <button className="tool-btn lib-new" disabled={busy} onClick={()=>void run(()=>createCanvas())}>新建</button>}
        {view==='all' && <button className="tool-btn" onClick={()=>go('trash')}>回收站</button>}
      </div>
      {(view==='all'||view==='trash')&&<input className="library-input" aria-label="查找画布" placeholder="按名称查找" autoFocus
        value={query} onChange={e=>setQuery(e.target.value)}/>}
      {view!=='settings'&&view!=='files'&&<>
        {view==='recent'&&<KnowledgeMenu close={close}/>}
        <div className="library-list">
          {!visible.length && view!=='recent'&&<div className="library-note">{query?'没有匹配的画布':'回收站为空'}</div>}
          {visible.map(row=><div key={row.id} className={`library-row${row.id===active?' current':''}`} data-canvas-id={row.id}>
            {rename===row.id?
              <form onSubmit={e=>{e.preventDefault();void run(()=>renameCanvas(row.id,name),false)}}>
                <input className="library-input" aria-label="画布名称" value={name} maxLength={90}
                  autoFocus onFocus={e=>e.target.select()} onChange={e=>setName(e.target.value)}/>
                <button disabled={busy} className="tool-btn">确定</button>
              </form>:
              <div className="library-line">
                <button className="library-open" disabled={busy||row.trashed} onClick={()=>void run(()=>openCanvas(row.id))}
                  title={row.title+(row.updatedAt?' · '+new Date(row.updatedAt).toLocaleString():'')} aria-current={row.id===active}>
                  <Cover row={row}/><span>{row.title}</span>
                </button>
                {row.trashed?<button className="tool-btn" onClick={()=>void run(()=>trashCanvas(row.id,false),false)}>恢复</button>:
                  <button className="lib-small lib-actions" aria-label={row.title+' 的更多操作'} aria-expanded={action===row.id}
                    onClick={()=>setAction(action===row.id?'':row.id)}>···</button>}
              </div>}
            {action===row.id && <div className="library-actions">
              {row.id!==HOME&&<button onClick={()=>{setRename(row.id);setName(row.title);setAction('')}}>重命名</button>}
              <button onClick={()=>void run(()=>duplicateCanvas(row.id))}>复制</button>
              <button onClick={()=>void run(()=>exportCanvas(row.id))}>导出画布包</button>
              {row.id!==HOME&&<button disabled={!row.updatedAt} onClick={()=>void run(()=>trashCanvas(row.id,true),false)}>移入回收站</button>}
            </div>}
          </div>)}
        </div>
        {view==='recent'&&<>
          <button className="lib-more" onClick={()=>go('all')}>更多 <span>›</span></button>
          <button className="lib-more yidu-example" disabled={busy} onClick={()=>void run(openExample)}>《乡土中国》示例画布 <span>›</span></button>
          <div className="library-footer">
            <button className="tool-btn" onClick={()=>input.current?.click()}>导入</button>
            <button className="tool-btn" onClick={()=>void run(()=>exportCanvas(active))}>导出画布包</button>
            {fs&&<button className="tool-btn" onClick={()=>void run(browse,false)}>打开文件夹</button>}
          </div>
          <button className="lib-more" onClick={()=>go('settings')}>
            {folder?'备份到 '+folder:'本机自动保存'}<span>设置 ›</span>
          </button>
        </>}
      </>}
      {view==='files'&&directory&&<div className="library-list">{files.map(file=>
        <button key={file} className="tool-btn" onClick={()=>void run(async()=>createCanvas(await readFromFolder(directory,file)))}>{file}</button>)}</div>}
      {view==='settings'&&<>
        <div className="library-note">{window.yiduDesktop
          ?'画布和附件自动保存在已读的本机资料库中。迁移网页版笔记时，请先在原浏览器导出画布包，再从这里的「导入」打开。'
          :'画布和附件自动存在当前浏览器。清除网站数据会清空本地库，建议另存一份到电脑文件夹。'}</div>
        <button className="tool-btn" onClick={()=>void run(()=>saveNow(true),false)}>立即保存　Ctrl + S</button>
        {fs&&<>
          <div className="library-note">{folder?'备份目录 · '+folder:'每张画布自动备份到独立文件夹，包含总稿、双向链接笔记和原件。'}</div>
          <button className="tool-btn" onClick={()=>void run(async()=>connectFolder(await pickFolder()),false)}>
            {folder?'更换备份目录':'设置备份目录'}
          </button>
          {!folder&&<button className="tool-btn" onClick={()=>void run(async()=>{
            const dir=await previousFolder(true);await connectFolder(dir??await pickFolder());
          },false)}>重连上次</button>}
          {(folder||warning)&&<button className="tool-btn" onClick={()=>void run(disconnectFolder,false)}>停止文件夹备份</button>}
        </>}
        {!fs&&<div className="library-note">当前环境不支持目录授权。可通过导出保存含附件的单文件副本。</div>}
        {library.backingUp&&<div className="library-note">正在备份附件与画布…</div>}
      </>}
      {(message||error||warning)&&<div className="library-error" role="alert">{message||error||warning}</div>}
    </div>}
  </div>;
}

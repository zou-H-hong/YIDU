import type {CanvasFile} from '../store/types';
import { useEffect } from 'react';
import { create } from 'zustand';
import { assetStore } from '../assets/assetStore';
import { useCanvasStore } from '../store/canvasStore';
import { useConnectStore } from '../edges/connectStore';
import { flushProgress, useReaderStore } from '../reader/readerStore';
import { newId } from '../utils/id';
import { idbGet, idbSet } from './idb';
import { emptyCanvasFile } from './schema';
import { assetPaths, getEntry, listEntries, liveSnapshot, readEntry, recentFirst,
  saveEntry, setTrashed, type Entry, type Snapshot } from './library';
import { FolderBackup, previousFolder, rememberFolder } from './fsAdapter';
import { FallbackAdapter } from './fallbackAdapter';

type Library = {
  active:string; sampleId?:string; entries:Entry[]; ready:boolean; busy:boolean;
  status:'idle'|'dirty'|'saving'|'saved'|'error'; error:string;
  folder:string; warning:string; backingUp:boolean;
};
export const useLibrary=create<Library>(()=>({
  active:newId(),entries:[],ready:false,busy:false,status:'idle',error:'',
  folder:'',warning:'',backingUp:false,
}));
const state=useLibrary.getState, patch=useLibrary.setState;
const store=useCanvasStore.getState;
let current:Entry|undefined;
let generation=0, saved=0, loading=false;
let timer:number|undefined, writing:Promise<void>|undefined;
let folder:FolderBackup|undefined;
const backups=new Map<string,Snapshot>();
let backupTimer:number|undefined, syncing:Promise<void>|undefined;

function remember(entry:Entry) {
  patch(s=>({entries:[entry,...s.entries.filter(e=>e.id!==entry.id)].sort(recentFirst)}));
}

export function errorText(e:unknown) {
  if(e instanceof DOMException && e.name==='QuotaExceededError')return '本机存储空间不足，请立即导出画布。';
  return e instanceof Error ? e.message : '本机保存失败，请导出画布。';
}

// 文件夹是第二份副本，权限过期或磁盘暂时不可用时仍然可以保存到本地库。
function enqueueBackup(id:string,snapshot:Snapshot) {
  if(!folder)return;
  backups.set(id,snapshot);
  window.clearTimeout(backupTimer);
  backupTimer=window.setTimeout(()=>void flushBackup(),600);
}
async function flushBackup():Promise<void> {
  window.clearTimeout(backupTimer);
  if(syncing)return syncing;
  if(!folder || !backups.size)return;
  const target=folder;
  patch({backingUp:true});
  syncing=(async()=>{
    while(target===folder && backups.size){
      const [id,snapshot]=backups.entries().next().value!;
      await target.save(id,snapshot);
      if(backups.get(id)===snapshot)backups.delete(id);
    }
    patch({warning:''});
  })().catch(e=>patch({warning:'文件夹备份失败。'+errorText(e)}))
    .finally(()=>{syncing=undefined;patch({backingUp:false})});
  return syncing;
}

async function persist() {
  while(saved!==generation){
    const revision=generation, id=state().active;
    const snapshot=liveSnapshot(store().toCanvasFile());
    patch({status:'saving'});
    const entry=await saveEntry(id,snapshot,current);
    current=entry;
    saved=revision;
    remember(entry);
    enqueueBackup(id,snapshot);
    if(saved===generation){
      store().markClean();
      patch({status:'saved',error:''});
    }
  }
}

export async function saveNow(backup=false) {
  window.clearTimeout(timer);
  do {
    if(!writing && saved!==generation){
      writing=persist().catch(e=>{
        patch({status:'error',error:errorText(e)});
        throw e;
      }).finally(()=>{writing=undefined});
    }
    if(writing)await writing;
  }while(saved!==generation);
  if(backup)await flushBackup();
}

function changed(){
  if(loading || !state().ready)return;
  generation++;
  if(state().status!=='dirty')patch({status:'dirty'});
  // 首次变更即排定写入，连续输入和拖动不会无限推迟保存。
  if(timer!==undefined)window.clearTimeout(timer);
  const deadline=firstChange??=Date.now()+650;
  timer=window.setTimeout(()=>{firstChange=undefined;void saveNow().catch(()=>{})},
    Math.max(0,Math.min(140,deadline-Date.now())));
}
let firstChange:number|undefined;

function activate(entry:Entry,snapshot:Snapshot) {
  loading=true;
  try {
    useConnectStore.getState().cancel();
    useReaderStore.getState().close();
    current=entry;
    store().loadCanvas(snapshot.canvas);
    snapshot.assets.forEach((blob,path)=>assetStore.put(path,blob));
    patch({active:entry.id,status:'saved',error:''});
    remember(entry);
  } finally {loading=false}
}

async function openSaved(entry:Entry){
  const snapshot=await readEntry(entry.id);
  const latest=await getEntry(entry.id);
  if(!latest || latest.trashed || latest.revision!==entry.revision)throw new Error('画布已更新，请重新打开列表。');
  await idbSet('lastCanvas',entry.id);
  activate(entry,snapshot);
  enqueueBackup(entry.id,snapshot);
}

let booted=false;
async function start() {
  if(booted)return;
  booted=true;
  try {
    const entries=(await listEntries()).sort(recentFirst);
    patch({entries});
    const last=await idbGet<string>('lastCanvas');
    const active=entries.find(e=>!e.trashed&&e.id===last)??entries.find(e=>!e.trashed);
    const demo=import.meta.env.DEV && window.location.hash==='#demo';
    const existing=store().blocks.length || store().icons.length || store().edges.length;
    if(!demo && active && !existing)await openSaved(active);
    if(!demo && await idbGet<boolean>('backupEnabled')){
      try {
        const dir=await previousFolder();
        if(dir){
          folder=new FolderBackup(dir);
          patch({folder:dir.name});
          if(current)enqueueBackup(current.id,liveSnapshot(store().toCanvasFile()));
        }
      }catch(e){patch({warning:errorText(e)})}
    }
  } catch(e){patch({status:'error',error:errorText(e)})}
  finally{
    patch({ready:true});
    if(!current && store().dirty)changed();
  }
}

export function useAutosave(){
  useEffect(()=>{
    const unsubscribe=useCanvasStore.subscribe((s,p)=>{
      if(s.blocks!==p.blocks || s.edges!==p.edges || s.groups!==p.groups || s.icons!==p.icons ||
         s.hiddenReplies!==p.hiddenReplies || s.sidebarAnswers!==p.sidebarAnswers || s.annotations!==p.annotations || s.title!==p.title || s.viewport!==p.viewport)changed();
    });
    void start();
    const offClose=window.yiduDesktop?.onClose(async()=>{
      if(state().busy)throw Error('画布切换中');
      flushProgress();
      await saveNow(true);
      if(state().busy||state().status==='error'||saved!==generation)throw Error('保存尚未完成');
    });
    const flush=()=>{void saveNow(true).catch(()=>{})};
    const hidden=()=>{if(document.visibilityState==='hidden')flush()};
    const guard=(e:BeforeUnloadEvent)=>{
      if(generation!==saved){flush();e.preventDefault();e.returnValue='';}
    };
    const key=(e:KeyboardEvent)=>{
      if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='s'){
        e.preventDefault();
        if(!current)changed();
        flush();
      }
    };
    document.addEventListener('visibilitychange',hidden);
    window.addEventListener('pagehide',flush);
    window.addEventListener('beforeunload',guard);
    window.addEventListener('keydown',key);
    return ()=>{
      offClose?.();
      unsubscribe();
      document.removeEventListener('visibilitychange',hidden);
      window.removeEventListener('pagehide',flush);
      window.removeEventListener('beforeunload',guard);
      window.removeEventListener('keydown',key);
    };
  },[]);
}

// 切换前等待最后一笔落库。加载成功后才替换当前画布和运行时附件。
async function switchTask(task:()=>Promise<void>){
  if(state().busy || !state().ready)return;
  patch({busy:true});
  try{await saveNow();await task()}
  finally{patch({busy:false})}
}
async function install(snapshot:Snapshot){
  const {canvas,assets}=snapshot;
  if(assetPaths(canvas).some(path=>!assets.has(path)))throw new Error('这个文件没有内嵌全部附件，请使用「打开文件夹」读取原目录。');
  const id=newId();
  const now=new Date().toISOString();
  canvas.meta={...canvas.meta,title:canvas.meta.title||'未命名画布',updatedAt:now};
  const entry=await saveEntry(id,snapshot);
  activate(entry,snapshot);
  enqueueBackup(id,snapshot);
}

export const createCanvas=(snapshot:Snapshot={canvas:emptyCanvasFile(),assets:new Map()})=>
  switchTask(()=>install(snapshot));

// 非当前画布也走相同的版本检查、备份和目录更新，不切换用户正在阅读的文稿。
export async function editOtherCanvas(id:string, initial:CanvasFile|undefined, edit:(file:CanvasFile)=>boolean) {
  const entry=await getEntry(id);
  if(entry?.trashed||(!entry&&!initial))throw Error('目标画布不可用');
  const snapshot=entry?await readEntry(id):{canvas:initial!,assets:new Map<string,Blob>()};
  if(!edit(snapshot.canvas))return;
  if(state().active===id||state().busy)throw Error('画布正在切换，请重试');
  snapshot.canvas.meta.updatedAt=new Date().toISOString();
  remember(await saveEntry(id,snapshot,entry,false));
  enqueueBackup(id,snapshot);
}
export async function ensureSaved(){
  if(!current)changed();
  await saveNow();
}

export const openCanvas=(id:string)=>switchTask(async()=>{
  if(id===state().active)return;
  const entry=await getEntry(id);
  if(entry && !entry.trashed)await openSaved(entry);
});

export const renameCanvas=(id:string,title:string)=>switchTask(async()=>{
  const name=title.trim()||'未命名画布';
  if(id===state().active){
    useCanvasStore.setState({title:name,dirty:true});
    if(!current)changed();
    await saveNow();
    return;
  }
  const entry=await getEntry(id);
  if(!entry)return;
  const snapshot=await readEntry(id);
  snapshot.canvas.meta.title=name;
  snapshot.canvas.meta.updatedAt=new Date().toISOString();
  remember(await saveEntry(id,snapshot,entry,false));
  enqueueBackup(id,snapshot);
});

export const duplicateCanvas=(id:string)=>switchTask(async()=>{
  const snapshot=id===state().active?liveSnapshot(store().toCanvasFile()):await readEntry(id);
  snapshot.canvas.meta={...snapshot.canvas.meta,title:snapshot.canvas.meta.title+' 副本',createdAt:new Date().toISOString()};
  await install(snapshot);
});

export const trashCanvas=(id:string,trash:boolean)=>switchTask(async()=>{
  const entry=await getEntry(id);
  if(!entry)return;
  if(id===state().active && trash){
    const next=state().entries.find(e=>!e.trashed&&e.id!==id);
    if(next)await openSaved(next);
    else await install({canvas:emptyCanvasFile(),assets:new Map()});
  }
  remember(await setTrashed(entry,trash));
});

export async function exportCanvas(id:string){
  const snapshot=id===state().active?liveSnapshot(store().toCanvasFile()):await readEntry(id);
  await new FallbackAdapter().export(snapshot.canvas,snapshot.assets);
}

export async function connectFolder(dir:FileSystemDirectoryHandle) {
  await saveNow();
  if(syncing)await syncing;
  backups.clear();
  folder=new FolderBackup(dir);
  patch({folder:dir.name,warning:''});
  try{await rememberFolder(dir);await idbSet('backupEnabled',true)}
  catch{patch({warning:'本次已连接，下次启动需要重新选择目录。'})}
  if(!current)changed();
  await saveNow();
  enqueueBackup(state().active,liveSnapshot(store().toCanvasFile()));
  await flushBackup();
}
export async function disconnectFolder(){
  await saveNow(true);
  folder=undefined;
  backups.clear();
  patch({folder:'',warning:''});
  await idbSet('backupEnabled',false);
  await rememberFolder(null);
}

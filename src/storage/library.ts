import type { CanvasFile } from '../store/types';
import { assetStore, mimeOf } from '../assets/assetStore';
import { newId } from '../utils/id';
import { idbGet, idbList, idbWrite } from './idb';
import { migrateCanvas } from './schema';

export interface Entry {
  id:string;
  title:string;
  createdAt:string;
  updatedAt:string;
  revision:string;
  paths:string[];
  image?:string;
  preview:string;
  trashed?:boolean;
}

export interface Snapshot {canvas:CanvasFile; assets: Map<string,Blob>}
const key = (id:string) => 'entry:'+id;
export const blobKey = (id:string,path:string) => 'asset:'+id+':'+path;
export const listEntries = () => idbList<Entry>('entry:');
export const getEntry = (id:string) => idbGet<Entry>(key(id));
export const recentFirst = (a:Entry,b:Entry)=>b.updatedAt.localeCompare(a.updatedAt);

export function assetPaths(canvas:CanvasFile) {
  const paths = new Set<string>();
  for (const b of canvas.blocks) {
    if ('assetRef' in b) paths.add(b.assetRef.path);
    if (b.kind==='video' && b.poster) paths.add(b.poster.path);
  }
  for(const b of [...canvas.blocks,...canvas.sidebarAnswers??[]]){
    if(b.kind==='text')for(const img of b.generation?.images??[])paths.add(img.path);
  }
  for (const path of paths) {
    if (!/^assets\/[^/\\]+$/.test(path)) throw new Error('附件路径无效，请检查原文件。');
  }
  return [...paths];
}

export function liveSnapshot(canvas:CanvasFile): Snapshot {
  const assets = new Map<string,Blob>();
  for (const path of assetPaths(canvas)) {
    const file = assetStore.get(path);
    if (!file) throw new Error('缺少附件，请从原文件夹重新打开。');
    assets.set(path,file);
  }
  return {canvas,assets};
}

function previewText(canvas:CanvasFile) {
  const first=canvas.blocks[0]??canvas.sidebarAnswers?.[0];
  if(!first)return canvas.edges.length?'连线':canvas.icons.length?'标注':'';
  if(first.kind==='text') {
    const content=(node:Record<string,unknown>):string=>typeof node.text==='string' ? node.text :
      Array.isArray(node.content) ? node.content.slice(0,3).map(content).join('') : '';
    return content(first.doc).trim().slice(0,32);
  }
  if(first.kind==='quote')return first.quote.slice(0,32);
  if('fileName' in first)return first.fileName;
  return first.kind==='video'?'视频':'图片';
}

export async function saveEntry(id:string, snapshot:Snapshot, old?:Entry, active=true) {
  const {canvas,assets}=snapshot;
  const paths=assetPaths(canvas);
  const entry:Entry={
    ...canvas.meta,id,revision:newId(),paths,trashed:old?.trashed,
    image:canvas.blocks.find(b=>b.kind==='image')?.assetRef.path,preview:previewText(canvas),
  };
  const records:[string,unknown][]=[[key(id),entry],['doc:'+id,canvas]];
  if(active)records.push(['lastCanvas',id]);
  for(const path of paths){
    if(old?.paths.includes(path))continue;
    const blob=assets.get(path);
    if(!blob)throw new Error('附件不完整，已保留上次保存的版本。');
    // 原始 File 可能来自可移动介质。只存独立的 Blob，不记录外部路径。
    records.push([blobKey(id,path),blob.slice(0,blob.size,blob.type||mimeOf(path))]);
  }
  const removed=old?.paths.filter(p=>!paths.includes(p)).map(p=>blobKey(id,p))??[];
  await idbWrite(records,removed,{key:key(id),revision:old?.revision});
  return entry;
}

export async function setTrashed(entry:Entry,trashed:boolean) {
  const next={...entry,trashed,revision:newId()};
  await idbWrite([[key(entry.id),next]],[],{key:key(entry.id),revision:entry.revision});
  return next;
}

export async function readEntry(id:string):Promise<Snapshot> {
  const canvas=migrateCanvas(await idbGet('doc:'+id));
  if(!canvas)throw new Error('无法读取这张画布，原有数据已保留。');
  const assets=new Map<string,Blob>();
  await Promise.all(assetPaths(canvas).map(async path=>{
    const blob=await idbGet<Blob>(blobKey(id,path));
    if(!blob)throw new Error('本机附件缺失，请尝试从备份还原。');
    assets.set(path,blob);
  }));
  return {canvas,assets};
}

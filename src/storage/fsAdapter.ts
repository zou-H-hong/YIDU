import {packageFiles,readPackage} from './package';
import {safeName} from './manuscript';
import { idbGet, idbSet } from './idb';
import { assetPaths, type Snapshot } from './library';
import { decodePortable } from './fallbackAdapter';

declare global {
  interface Window {
    showDirectoryPicker?: (opts?: { mode?: string; id?: string }) => Promise<FileSystemDirectoryHandle>;
  }
  interface FileSystemDirectoryHandle {
    values(): AsyncIterableIterator<FileSystemHandle>;
  }
}

export const supportsFsAccess = () => typeof window.showDirectoryPicker === 'function';
export const pickFolder = () => window.showDirectoryPicker!({ mode:'readwrite',id:'text-canvas' });

export async function folderFiles(dir:FileSystemDirectoryHandle) {
  const names:string[]=[];
  for await(const file of dir.values()) {
    if(file.kind==='directory'&&file.name.endsWith('.canvas'))names.push(file.name);
    if(file.kind==='file'&&(file.name==='canvas.json'||/\.canvas\.(json|zip)$/.test(file.name)))names.push(file.name);
  }
  return names.sort((a,b)=>a.localeCompare(b,'zh'));
}

export async function readFromFolder(dir:FileSystemDirectoryHandle,name:string):Promise<Snapshot> {
  if(name==='canvas.json'||name.endsWith('.canvas')){
    const root=name==='canvas.json'?dir:await dir.getDirectoryHandle(name);
    return readPackage(async path=>{
      const parts=path.split('/'),file=parts.pop()!;
      let parent=root;
      for(const dirName of parts)parent=await parent.getDirectoryHandle(dirName);
      return (await parent.getFileHandle(file)).getFile();
    });
  }
  const file=await (await dir.getFileHandle(name)).getFile();
  const snapshot=await decodePortable(file);
  for(const path of assetPaths(snapshot.canvas)){
    if(snapshot.assets.has(path))continue;
    const assets=await dir.getDirectoryHandle('assets');
    snapshot.assets.set(path,await (await assets.getFileHandle(path.slice(7))).getFile());
  }
  return snapshot;
}

type PermissionDir = FileSystemDirectoryHandle & {
  queryPermission?:(opts:{mode:'readwrite'})=>Promise<PermissionState>;
  requestPermission?:(opts:{mode:'readwrite'})=>Promise<PermissionState>;
};
export async function previousFolder(ask=false) {
  const dir=await idbGet<PermissionDir>('dirHandle');
  if(!dir)return null;
  const mode={mode:'readwrite'} as const;
  if(!dir.queryPermission || await dir.queryPermission(mode)==='granted')return dir;
  if(ask && await dir.requestPermission?.(mode)==='granted')return dir;
  throw new Error('文件夹需要重新授权，本机自动保存仍可用。');
}
export const rememberFolder=(dir:FileSystemDirectoryHandle|null)=>idbSet('dirHandle',dir);

async function write(dir:FileSystemDirectoryHandle,name:string,data:string|Blob) {
  const file=await dir.getFileHandle(name,{create:true});
  const stream=await file.createWritable();
  try { await stream.write(data); await stream.close(); }
  catch(e){await stream.abort().catch(()=>{});throw e}
}

// 文件名含独立 ID，两个同名画布不会互相覆盖。先写完附件，最后发布 JSON。
export class FolderBackup {
  private names = new Map<string,string>();
  private written?:{id:string;files:Map<string,Blob|string>};
  constructor(readonly dir:FileSystemDirectoryHandle) {}
  async save(id:string,snapshot:Snapshot) {
    let name=this.names.get(id);
    if(!name){
      const suffix='-'+id+'.canvas';
      name=(await folderFiles(this.dir)).find(n=>n.endsWith(suffix))??safeName(snapshot.canvas.meta.title)+suffix;
      this.names.set(id,name);
    }
    const files=await packageFiles(snapshot);
    const root=await this.dir.getDirectoryHandle(name,{create:true});
    const previous=this.written?.id===id?this.written.files:undefined;
    // 失败后下一次全量写出，避免沿用写入一半时的旧缓存。
    this.written=undefined;
    for(const [path,data] of files){
      if(previous?.get(path)===data)continue;
      const parts=path.split('/'),file=parts.pop()!;
      let parent=root;
      for(const dirName of parts)parent=await parent.getDirectoryHandle(dirName,{create:true});
      if(path==='canvas.json'){
        try{
          const old=await (await root.getFileHandle(file)).getFile();
          if(old.size)await write(root,'canvas.json.bak',old);
        }catch(e){if((e as Error).name!=='NotFoundError')throw e}
      }
      await write(parent,file,data);
    }
    this.written={id,files};
  }
}

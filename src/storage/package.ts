import {readWeb} from '../reader/webSnapshot';
import {assetPaths,type Snapshot} from './library';
import {migrateCanvas} from './schema';
import {keyFor,manuscript,safeName} from './manuscript';

type Resource={path:string;mime:string;size:number;webImages?:boolean};
type Manifest={version:1;assets:Record<string,Resource>};
export type Files=Map<string,Blob|string>;

const webCopies=new WeakMap<Blob,Promise<{snapshot:Blob;body:string;images:Map<string,Blob>}>>();
function webCopy(blob:Blob,key:string){
  const cached=webCopies.get(blob);
  if(cached)return cached;
  const job=readWeb(blob).then(article=>{
    const images=new Map<string,Blob>();
    const pictures:Record<number,string[]>={};
    const body=article.text.split('\n\n').map((part,i)=>{
      const rows=[part.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/\[/g,'\\[')];
      for(const src of article.pictures[i]??[]){
        const [meta,data]=src.split(',');
        const type=meta.slice(5,-7);
        const path='网页图片/'+key+'/'+(images.size+1)+'.'+type.split('/')[1];
        images.set(path,new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type}));
        (pictures[i]??=[]).push(path);
        rows.push('![插图]('+path+')');
      }
      return rows.join('\n\n');
    }).join('\n\n');
    const snapshot=new Blob([JSON.stringify({...article,pictures})],{type:blob.type});
    return {body,images,snapshot};
  });
  webCopies.set(blob,job);
  return job;
}

// ZIP 和本地目录共用同一份清单。附件路径独立于标题和画布内排版。
export async function packageFiles({canvas,assets}:Snapshot){
  const files:Files=new Map(),originals=new Map<string,string>(),web=new Map<string,string>();
  const manifest:Manifest={version:1,assets:{}};
  const uploads=new Map<string,string>();
  for(const b of [...canvas.blocks,...canvas.sidebarAnswers??[]]){
    if(b.kind==='text')for(const img of b.generation?.images??[])uploads.set(img.path,img.name);
  }
  for(const key of assetPaths(canvas)){
    const blob=assets.get(key);
    if(!blob)throw Error('缺少附件，无法生成完整画布包。');
    const b=canvas.blocks.find(b=>'assetRef' in b&&b.assetRef.path===key);
    const id=keyFor(key.slice(7).split('.')[0]);
    const name=b&&'fileName' in b?b.fileName:b?.kind==='image'&&b.alt?b.alt:uploads.get(key)??key.slice(7);
    const isWeb=b?.kind==='book'&&b.format==='web';
    const path=isWeb?'原件/'+id+'/网页.json':'原件/'+id+'/'+safeName(name);
    if(files.has(path))throw Error('附件重名，请检查原件。');
    files.set(path,blob);originals.set(key,path);
    manifest.assets[key]={path,mime:blob.type,size:blob.size};
    if(isWeb&&!b.web?.linkOnly){
      const copy=await webCopy(blob,id);
      files.set(path,copy.snapshot);
      manifest.assets[key]={path,mime:blob.type,size:copy.snapshot.size,webImages:true};
      web.set(key,copy.body);
      for(const [p,image] of copy.images)files.set(p,image);
    }
  }
  for(const [p,text] of manuscript(canvas,originals,web))files.set(p,text);
  files.set('canvas.json',JSON.stringify({...canvas,package:manifest},null,2));
  return files;
}

export async function readPackage(read:(name:string)=>Promise<Blob>):Promise<Snapshot>{
  const raw=JSON.parse(await (await read('canvas.json')).text());
  const manifest=raw.package as Manifest;
  delete raw.package;
  const canvas=migrateCanvas(raw);
  if(!canvas||manifest?.version!==1||!manifest.assets)throw Error('无法识别这个画布包。');
  const assets=new Map<string,Blob>();
  for(const key of assetPaths(canvas)){
    const entry=manifest.assets[key];
    if(!entry||!/^原件\/[^/\\]+\/[^/\\]+$/.test(entry.path)||entry.path.split('/').some(s=>s==='.'||s==='..'))
      throw Error('画布包附件清单无效。');
    const blob=await read(entry.path);
    if(blob.size!==entry.size)throw Error('附件不完整 · '+entry.path);
    if(!entry.webImages){
      assets.set(key,blob.slice(0,blob.size,entry.mime));
      continue;
    }
    // 包中每张插图仅存一次。导入时再还原为本地阅读器的独立快照。
    const article=JSON.parse(await blob.text());
    let count=0,bytes=0;
    for(const paths of Object.values(article.pictures) as string[][]){
      for(const [i,path] of paths.entries()){
        const match=/^网页图片\/[\w.-]+\/\d+\.(png|jpeg|gif|webp|avif)$/.exec(path);
        if(!match||path.split('/').includes('..')||++count>48)throw Error('网页图片清单无效。');
        const image=await read(path);
        bytes+=image.size;
        if(bytes>28*1024*1024)throw Error('网页插图过大。');
        paths[i]=await new Promise<string>((resolve,reject)=>{
          const reader=new FileReader();
          reader.onerror=()=>reject(Error('无法还原网页图片'));
          reader.onload=()=>resolve(String(reader.result));
          reader.readAsDataURL(image.slice(0,image.size,'image/'+match[1]));
        });
      }
    }
    assets.set(key,new Blob([JSON.stringify(article)],{type:entry.mime}));
  }
  return {canvas,assets};
}

export async function archive(snapshot:Snapshot){
  const {default:JSZip}=await import('jszip');
  const zip=new JSZip();
  for(const [path,data] of await packageFiles(snapshot)){
    zip.file(path,data,{compression:typeof data==='string'?'DEFLATE':'STORE'});
  }
  return zip.generateAsync({type:'blob',streamFiles:true});
}

export async function unpack(blob:Blob){
  const {default:JSZip}=await import('jszip');
  const zip=await JSZip.loadAsync(blob);
  return readPackage(async name=>{
    const file=zip.file(name);
    if(!file)throw Error('画布包缺少 '+name);
    return file.async('blob');
  });
}

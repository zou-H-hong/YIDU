import type { CanvasFile } from '../store/types';
import { assetPaths, type Snapshot } from './library';
import { migrateCanvas } from './schema';

import {archive,unpack} from './package';
import {safeName} from './manuscript';

// 旧版内嵌 JSON 继续可读，新版使用独立画布包。
export async function decodePortable(file: Blob):Promise<Snapshot> {
  if(await file.slice(0,2).text()==='PK')return unpack(file);
  const raw=JSON.parse(await file.text());
  const canvas=migrateCanvas(raw);
  if(!canvas)throw new Error('无法识别这个画布文件。');
  const assets=new Map<string,Blob>();
  for(const path of assetPaths(canvas)){
    const url=raw.embeddedAssets?.[path];
    if(typeof url!=='string')continue;
    const match=/^data:([^,]*);base64,/.exec(url);
    if(!match)throw new Error('内嵌附件无法解析。');
    const bytes=Uint8Array.from(atob(url.slice(match[0].length)),c=>c.charCodeAt(0));
    assets.set(path,new Blob([bytes],{type:match[1]}));
  }
  delete raw.embeddedAssets;
  return {canvas,assets};
}

export class FallbackAdapter {
  get kind(): 'fallback' {
    return 'fallback';
  }

  /** 导出下载 */
  async export(canvas: CanvasFile, assets?: Map<string, Blob>): Promise<void> {
    const copy=await archive({canvas,assets:assets??new Map()});
    const a=document.createElement('a');
    a.href=URL.createObjectURL(copy);
    a.download=safeName(canvas.meta.title||'画布')+'.canvas.zip';
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),15000);
  }
}

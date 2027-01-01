import type {WebArticle} from './webArticle';

// 打开本地画布时绝不再拉取远程图片。
export async function readWeb(blob:Blob){
  const data=JSON.parse(await blob.text()) as WebArticle;
  if(typeof data.text!=='string')throw Error('网页快照损坏');
  const pictures:Record<number,string[]>={};
  for(const [index,list] of Object.entries(data.pictures??{})){
    if(Array.isArray(list)&&/^\d+$/.test(index))
      pictures[Number(index)]=list.filter(item=>typeof item==='string'&&/^data:image\/(png|jpeg|gif|webp|avif);base64,[a-z0-9+/=\s]+$/i.test(item));
  }
  const headings=Array.isArray(data.headings)?data.headings.filter(h=>typeof h.title==='string'&&Number.isInteger(h.offset)):[];
  return {text:data.text,pictures,headings,title:data.title,url:data.url,savedAt:data.savedAt,missed:data.missed};
}

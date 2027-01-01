import { startActivity,type Tracker } from './activity';
/**
 * 本地向量库：文档切块 → embed → IndexedDB。
 * 按画布生命周期组织（每个画布一个 collection），检索用余弦相似度。
 */
import { useCanvasStore } from '../store/canvasStore';
import { embed, cosine } from './aiClient';
import { currentService, embeddingKey, loadSettings, isConfigured, type Service } from './services';

export interface VecChunk {
  id: string;
  /** 来源块 id（AiSourceBlock） */
  sourceId: string;
  text: string;
  vector: number[];
  space?: string;
  /** 在源文档中的序号 */
  index: number;
}

const DB_NAME = 'text-canvas-vectors';
const STORE = 'chunks';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const os = db.createObjectStore(STORE, { keyPath: 'id' });
        os.createIndex('bySource', 'sourceId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** 中英混排切块：按段落/句号聚合成 ~200 字的块 */
export function chunkText(text: string, maxLen = 200): string[] {
  const paras = text.split(/\n{2,}|(?<=[。！？.!?])\s*/).map((p) => p.trim()).filter(Boolean);
  const out: string[] = [];
  let cur = '';
  for (const p of paras) {
    if (cur && cur.length + p.length > maxLen) {
      out.push(cur);
      cur = '';
    }
    cur = cur ? `${cur}\n${p}` : p;
    while (cur.length > maxLen * 1.5) {
      out.push(cur.slice(0, maxLen));
      cur = cur.slice(maxLen);
    }
  }
  if (cur) out.push(cur);
  return out;
}

/** 分批调用，全部成功后在同一事务中替换该来源的索引。 */
export async function indexSource(sourceId:string,text:string,service=currentService(loadSettings(),'embedding')){
  const chunks=chunkText(text);
  const trace=startActivity('材料索引','本地分段');
  trace.update({sources:chunks.length});
  try{
    if(chunks.length && isConfigured(service,'embedding')){
      await writeVectors(sourceId,chunks,service,trace);
      trace.update({written:chunks.length});
    }else trace.update({search:'本地关键词'});
    trace.finish('完成');
    return chunks.length;
  }catch(error){trace.finish('失败');throw error}
}

async function writeVectors(sourceId:string,chunks:string[],service:Service,trace:Tracker){
  const space=embeddingKey(service);
  const vectors:number[][]=[];
  for(let i=0;i<chunks.length;i+=8){
    trace.update({stage:'向量化 · '+i+' / '+chunks.length+' 段'});
    const batch=await embed(chunks.slice(i,i+8),service,undefined,trace);
    if(vectors.length && vectors[0].length!==batch[0].length)throw new Error('向量维度发生变化，请重试。');
    vectors.push(...batch);
  }
  trace.update({stage:'写入本地索引'});
  const db=await openDb();
  try{
    await new Promise<void>((resolve,reject)=>{
      const tx=db.transaction(STORE,'readwrite');
      const os=tx.objectStore(STORE);
      const del=os.index('bySource').openCursor(IDBKeyRange.only(sourceId));
      del.onsuccess=()=>{
        const cursor=del.result;
        if(cursor){
          if(cursor.value.space===space || !cursor.value.space)cursor.delete();
          cursor.continue();
          return;
        }
        chunks.forEach((text,index)=>os.put({id:JSON.stringify([space,sourceId,index]),sourceId,text,space,
          vector:vectors[index],index} satisfies VecChunk));
      };
      tx.oncomplete=()=>resolve();
      tx.onabort=()=>reject(tx.error);
    });
  }finally{db.close()}
}

type Hit={chunk:VecChunk;score:number};
function rank(hits:Hit[],chunk:VecChunk,score:number,limit:number){
  if(hits.length>=limit && score<=hits[hits.length-1].score)return;
  hits.push({chunk,score});
  hits.sort((a,b)=>b.score-a.score);
  if(hits.length>limit)hits.pop();
}

export async function search(queryVec:number[],topK=5,excludeSourceId?:string,
    service=currentService(loadSettings(),'embedding'),matched=new Set<string>()):Promise<VecChunk[]>{
  if(!service || topK<1)return [];
  const space=embeddingKey(service);
  const ids=useCanvasStore.getState().blocks
    .filter(b=>(b.kind==='ai-source'||b.kind==='quote')&&b.id!==excludeSourceId).map(b=>b.id);
  if(!ids.length)return [];
  const db=await openDb();
  const hits:Hit[]=[];
  try{
    await new Promise<void>((resolve,reject)=>{
      const tx=db.transaction(STORE,'readonly');
      const idx=tx.objectStore(STORE).index('bySource');
      for(const id of ids){
        const req=idx.openCursor(IDBKeyRange.only(id));
        req.onsuccess=()=>{
          const cursor=req.result;
          if(!cursor)return;
          const chunk=cursor.value as VecChunk;
          if(chunk.space===space && chunk.vector.length===queryVec.length){
            matched.add(id);
            rank(hits,chunk,cosine(queryVec,chunk.vector),topK);
          }
          cursor.continue();
        };
      }
      tx.oncomplete=()=>resolve();
      tx.onabort=()=>reject(tx.error);
    });
  }finally{db.close()}
  return hits.map(h=>h.chunk);
}

// 中文用相邻双字，英文按词。没有向量索引的来源仍可参与查找。
function tokens(text:string){
  const parts=text.toLowerCase().match(/[\u3400-\u9fff]+|[a-z0-9]+/g)??[];
  const result=new Set<string>();
  for(const part of parts){
    if(!/^[\u3400-\u9fff]/.test(part) || part.length<2)result.add(part);
    else for(let i=1;i<part.length;i++)result.add(part.slice(i-1,i+1));
  }
  return result;
}
// 每份材料原子写入，检查首段的键即可统计，不取出原文或向量。
export async function indexedSourceCount(ids:string[],space:string){
  if(!ids.length)return 0;
  const db=await openDb();
  try{
    return await new Promise<number>((resolve,reject)=>{
      const tx=db.transaction(STORE,'readonly');
      const os=tx.objectStore(STORE);
      let found=0;
      for(const id of ids){
        const first=os.getKey(JSON.stringify([space,id,0]));
        first.onsuccess=()=>{if(first.result!==undefined)found++};
      }
      tx.oncomplete=()=>resolve(found);
      tx.onabort=()=>reject(tx.error);
    });
  }finally{db.close()}
}

export async function retrieve(source:string,service?:Service,exclude?:string,trace?:Tracker):Promise<VecChunk[]>{
  const blocks=useCanvasStore.getState().blocks.filter(b=>b.id!==exclude);
  const matched=new Set<string>();
  let semantic:VecChunk[]=[];
  const ids=blocks.filter(b=>b.kind==='ai-source'||b.kind==='quote').map(b=>b.id);
  if(isConfigured(service,'embedding') && await indexedSourceCount(ids,embeddingKey(service))){
    trace?.update({stage:'向量化检索词'});
    const [query]=await embed([source.slice(0,2000)],service,undefined,trace);
    semantic=await search(query,5,exclude,service,matched);
  }
  trace?.update({search:matched.size?(matched.size<ids.length?'语义与关键词':'语义检索'):'本地关键词'});
  const terms=tokens(source.slice(0,2000));
  const hits:Hit[]=[];
  for(const b of blocks){
    if(matched.has(b.id))continue;
    const text=b.kind==='ai-source'?b.rawText:b.kind==='quote'?[b.quote,b.note].filter(Boolean).join(' '):'';
    if(!text)continue;
    chunkText(text).forEach((fragment,index)=>{
      const words=tokens(fragment);
      let score=0;
      for(const term of terms)if(words.has(term)||term.length===1&&fragment.includes(term))score++;
      if(score)rank(hits,{sourceId:b.id,id:b.id+':'+index,index,text:fragment,vector:[]},
        score/Math.sqrt(words.size||1),5);
    });
  }
  return [...semantic.slice(0,hits.length?4:5),...hits.map(h=>h.chunk)].slice(0,5);
}

/** 删除某源的全部片段 */
export async function removeSource(sourceId: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const idx = tx.objectStore(STORE).index('bySource');
    const req = idx.openCursor(IDBKeyRange.only(sourceId));
    req.onsuccess = () => {
      const c = req.result;
      if (c) {
        c.delete();
        c.continue();
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

/** 统计库中片段数 */
export async function countChunks(): Promise<number> {
  const db = await openDb();
  const n = await new Promise<number>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).count();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return n;
}

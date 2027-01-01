import type { Tracker } from './activity';
import { currentService, loadSettings, listedVision, modelKind, type Model, type Service, type Purpose } from './services';

export class AiError extends Error {}

// 清除用户常粘贴的完整方法路径，保留网关的子路径和版本号。
export function serviceBase(s:Service){
  let base=s.baseUrl.trim().replace(/\/+$/,'');
  if(s.provider!=='custom'){
    base=base.replace(/\/(chat\/completions|embeddings|messages|models|api\/(tags|chat|embed))$/i,'');
    if(s.provider==='anthropic' && !/\/v\d+$/.test(base))base+='/v1';
  }
  return base;
}
function endpoint(s:Service,path:string){
  let url:URL;
  try{url=new URL(serviceBase(s))}catch{throw new AiError('请填写完整的服务地址，含 http:// 或 https://。')}
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)
    throw new AiError('请使用不含账号、密钥或查询参数的服务地址。');
  if(!path.trim() || /^(?:\w+:|\/\/)/.test(path))throw new AiError('请填写相对于服务地址的接口路径。');
  return url.href.replace(/\/+$/,'')+'/'+path.trim().replace(/^\/+/,'');
}

type Fields=Record<string,string|string[]>;
function render(json:string,fields:Fields):Record<string,unknown>{
  let result:unknown;
  try{
    result=JSON.parse(json,(_key,value)=>{
      if(typeof value!=='string')return value;
      const exact=value.match(/^\{\{(\w+)\}\}$/);
      if(exact && Object.hasOwn(fields,exact[1]))return fields[exact[1]];
      return value.replace(/\{\{(\w+)\}\}/g,(match,k)=>Object.hasOwn(fields,k)?String(fields[k]):match);
    });
  }catch{throw new AiError('自定义模板必须是有效 JSON，变量需放在双引号中。')}
  if(!result||typeof result!=='object'||Array.isArray(result))throw new AiError('模板须为 JSON 对象。');
  return result as Record<string,unknown>;
}
function read(data:unknown,path:string):unknown{
  const [key,...rest]=path.trim().split('.');
  if(!key)return data;
  if(key==='*')return Array.isArray(data)?data.map(item=>read(item,rest.join('.'))):undefined;
  if(!data||typeof data!=='object'||!Object.hasOwn(data,key))return undefined;
  return read((data as Record<string,unknown>)[key],rest.join('.'));
}

async function request(s:Service,path:string,body?:unknown,signal?:AbortSignal,trace?:Tracker,role:Purpose='chat'):Promise<unknown>{
  const url=endpoint(s,path);
  const headers:Record<string,string>={};
  if(body!==undefined)headers['Content-Type']='application/json';
  const key=s.apiKey.trim();
  if(s.provider==='custom' && s.custom){
    for(const [name,value] of Object.entries(render(s.custom.headers,{key}))){
      if(typeof value!=='string')throw new AiError('自定义请求头只支持字符串。');
      if(!key && value.trim()==='Bearer')continue;
      headers[name]=value;
    }
  }else if(s.provider==='anthropic'){
    headers['anthropic-version']='2023-06-01';
    if(key)headers['x-api-key']=key;
    if(s.preset==='claude')headers['anthropic-dangerous-direct-browser-access']='true';
  }else if(s.preset==='mimo' && key)headers['api-key']=key;
  else if(key)headers.Authorization='Bearer '+key;
  const ctrl=new AbortController();
  const abort=()=>ctrl.abort();
  if(signal?.aborted)abort();
  signal?.addEventListener('abort',abort,{once:true});
  const timer=setTimeout(abort,body===undefined?15000:90000);
  try{
    trace?.sent(role,s);
    const res=await fetch(url,{method:body===undefined?'GET':'POST',headers,redirect:'error',
      credentials:'omit',body:body===undefined?undefined:JSON.stringify(body),signal:ctrl.signal});
    if(!res.ok){
      const msg:Record<number,string>={400:'请检查模型 ID、请求格式和参数',401:'请检查 API Key',403:'权限不足，请核对服务区域及模型授权',
        404:'接口路径或模型不存在',429:'调用受限，请检查额度或稍后再试'};
      throw new AiError(`请求失败（${res.status}）${msg[res.status]??'请检查服务状态'}`);
    }
    try{
      const data=await res.json();
      trace?.response(role,read(data,'model'));
      return data;
    }catch{throw new AiError('服务未返回 JSON，请核对接口地址。')}
  }catch(e){
    if(e instanceof AiError)throw e;
    if(ctrl.signal.aborted)throw new AiError(signal?.aborted?'已取消请求':'请求超时，请稍后重试。');
    throw new AiError('连接失败，请检查服务地址、网络和浏览器跨域访问限制。');
  }finally{
    signal?.removeEventListener('abort',abort);
    clearTimeout(timer);
  }
}

export async function discover(s:Service,signal?:AbortSignal):Promise<Model[]>{
  const custom=s.custom;
  const path=custom?.listPath??(s.provider==='ollama'?'/api/tags':'/models');
  const result=new Map<string,Model>();
  let after='';
  for(let page=0;page<10;page++){
    const data=await request(s,path+(after?'?after_id='+encodeURIComponent(after):''),undefined,signal);
    const list=custom?read(data,custom.listResult):Array.isArray(data)?data:read(data,'data')??read(data,'models');
    if(!Array.isArray(list))throw new AiError('未识别模型列表的返回格式。');
    for(const row of list){
      const id=typeof row==='string'?row:row?.id??row?.model??row?.name;
      if(typeof id!=='string'||!id.trim()||row?.status==='retired')continue;
      result.set(id,{id,kind:modelKind(id,row),vision:listedVision(row)});
    }
    const next=read(data,'last_id');
    if(s.provider!=='anthropic'||!read(data,'has_more')||typeof next!=='string'||after===next)break;
    after=next;
  }
  if(!result.size)throw new AiError('服务没有返回可用的模型 ID。');
  return [...result.values()];
}

export async function chat(prompt:string,s=currentService(loadSettings(),'chat'),signal?:AbortSignal,trace?:Tracker,images:string[]=[]):Promise<string>{
  if(!s?.chatModel.trim())throw new AiError('请在 AI 接入设置中选择对话模型。');
  const model=s.chatModel.trim();
  const messages:unknown[]=!images.length?[{role:'user',content:prompt}]:s.provider==='ollama'?
    [{role:'user',content:prompt,images:images.map(image=>image.split(',')[1])}]:[{role:'user',content:[
      {type:'text',text:prompt},...images.map(image=>s.provider==='anthropic'?
        {type:'image',source:{type:'base64',media_type:image.startsWith('data:image/jpeg;')?'image/jpeg':'image/png',data:image.split(',')[1]}}:
        {type:'image_url',image_url:{url:image}})
    ]}];
  let content:unknown;
  if(s.custom){
    const data=await request(s,s.custom.chatPath,render(s.custom.chatBody,{model,prompt,image:images[0]??'',images}),signal,trace);
    content=read(data,s.custom.chatResult);
  }else if(s.provider==='anthropic'){
    const data=await request(s,'/messages',{model,max_tokens:4096,messages},signal,trace);
    const parts=read(data,'content');
    content=Array.isArray(parts)?parts.filter(p=>p?.type==='text').map(p=>p.text).join('\n'):undefined;
  }else{
    const local=s.provider==='ollama';
    const data=await request(s,local?'/api/chat':'/chat/completions',{model,messages,stream:false},signal,trace);
    content=read(data,local?'message.content':'choices.0.message.content');
  }
  if(typeof content!=='string'||!content.trim())throw new AiError('未读取到回答，请检查模型是否支持对话和返回路径。');
  return content;
}

export async function embed(texts:string[],s=currentService(loadSettings(),'embedding'),signal?:AbortSignal,trace?:Tracker):Promise<number[][]>{
  if(!texts.length)return [];
  if(!s?.embedModel.trim()||s.provider==='anthropic')throw new AiError('请单独选择支持向量检索的模型。');
  const model=s.embedModel.trim();
  let vectors:unknown;
  if(s.custom){
    const data=await request(s,s.custom.embedPath,render(s.custom.embedBody,{model,input:texts}),signal,trace,'embedding');
    vectors=read(data,s.custom.embedResult);
  }else if(s.provider==='ollama'){
    vectors=read(await request(s,'/api/embed',{model,input:texts},signal,trace,'embedding'),'embeddings');
  }else{
    const data=read(await request(s,'/embeddings',{model,input:texts},signal,trace,'embedding'),'data');
    if(Array.isArray(data))vectors=data.sort((a,b)=>(a?.index??0)-(b?.index??0)).map(row=>row?.embedding);
  }
  if(!Array.isArray(vectors)||vectors.length!==texts.length||!vectors[0]?.length||
    !vectors.every(v=>Array.isArray(v)&&v.length===vectors[0].length&&v.every(Number.isFinite)))
    throw new AiError('返回的向量数量或维度无效，请检查向量模型和返回路径。');
  return vectors as number[][];
}

export function cosine(a:number[],b:number[]){
  if(a.length!==b.length)throw new AiError('向量维度不同，请重建索引。');
  let dot=0,na=0,nb=0;
  for(let i=0;i<a.length;i++){dot+=a[i]*b[i];na+=a[i]*a[i];nb+=b[i]*b[i]}
  return dot/(Math.sqrt(na)*Math.sqrt(nb)||1);
}

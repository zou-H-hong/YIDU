import { newId } from '../utils/id';

export type Protocol='openai-compatible'|'anthropic'|'ollama'|'custom';
export type Purpose='chat'|'embedding';
export type Model={id:string;vision?:boolean;kind:Purpose|'unknown'|'other'};
type Preset={id:string;name:string;url:string;provider:Protocol;section:string;symbol:string};
const open='openai-compatible';
function preset(id:string,name:string,url:string,symbol:string,section='国内服务',provider:Protocol=open):Preset {
  return {id,name,url,symbol,section,provider};
}
export const presets=[
  preset('deepseek','DeepSeek','https://api.deepseek.com','D'),
  preset('mimo','小米 MiMo','https://api.xiaomimimo.com/v1','Mi'),
  preset('kimi','Kimi','https://api.moonshot.cn/v1','K'),
  preset('qwen','通义千问','https://dashscope.aliyuncs.com/compatible-mode/v1','千'),
  preset('glm','智谱 GLM','https://open.bigmodel.cn/api/paas/v4','智'),
  preset('doubao','豆包 · 方舟','https://ark.cn-beijing.volces.com/api/v3','豆'),
  preset('minimax','MiniMax','https://api.minimax.cn/v1','M'),
  preset('openai','OpenAI','https://api.openai.com/v1','O','海外服务'),
  preset('claude','Claude','https://api.anthropic.com/v1','C','海外服务','anthropic'),
  preset('gemini','Gemini','https://generativelanguage.googleapis.com/v1beta/openai','G','海外服务'),
  preset('ollama','Ollama','http://localhost:11434','Ol','本地服务','ollama'),
  preset('lmstudio','LM Studio','http://localhost:1234/v1','LM','本地服务'),
  preset('compat','OpenAI 兼容','','O','自定义接口'),
  preset('messages','Claude 兼容','','C','自定义接口','anthropic'),
  preset('custom','完全自定义','','{ }','自定义接口','custom'),
];

export const templateDefaults={
  headers:'{"Authorization":"Bearer {{key}}"}',
  chatPath:'/chat/completions',
  chatBody:'{"model":"{{model}}","messages":[{"role":"user","content":"{{prompt}}"}]}',
  chatResult:'choices.0.message.content',
  embedPath:'/embeddings',
  embedBody:'{"model":"{{model}}","input":"{{input}}"}',
  embedResult:'data.*.embedding',
  listPath:'/models',listResult:'data.*.id',
};
export type Service={
  id:string; preset:string;name:string;provider:Protocol;baseUrl:string;apiKey:string;
  chatModel:string;embedModel:string;enabled:boolean;models:Model[];
  vectorOnly?:boolean;
  visionByModel?:Record<string,boolean>;
  custom?:typeof templateDefaults;
};
export type Settings={prompts?:import('./readingTools').Prompts;version:2;services:Service[];chatId:string;embeddingId:string;autoQuotes:boolean};
export const emptySettings=():Settings=>({version:2,services:[],chatId:'',embeddingId:'',autoQuotes:false});
export function makeService(p:Preset):Service{
  return {id:newId(),preset:p.id,name:p.name,provider:p.provider,baseUrl:p.url,apiKey:'',
    enabled:true,chatModel:'',embedModel:'',models:[],custom:p.provider==='custom'?{...templateDefaults}:undefined};
}
const KEY='text-canvas.ai.settings';
const changed='text-canvas-service-change';
export function loadSettings():Settings{
  const blank=emptySettings();
  try{
    const raw=JSON.parse(localStorage.getItem(KEY)||'null');
    if(!raw)return blank;
    if(raw.version===2 && Array.isArray(raw.services))return raw;
    // 老配置在用户保存新版设置前保持原样。已有对话和明确填写的向量模型仍可使用。
    const url=String(raw.baseUrl??'https://api.openai.com/v1').replace(/\/+$/,'');
    const p=presets.find(p=>p.url===url)??presets.find(p=>p.id===(raw.provider==='ollama'?'ollama':'compat'))!;
    const service={...makeService(p),id:'legacy',baseUrl:url,apiKey:raw.apiKey||'',
      chatModel:raw.chatModel||'',embedModel:raw.embedModel||'',provider:raw.provider||open};
    if(service.embedModel==='text-embedding-3-small' && p.id!=='openai')service.embedModel='';
    return {...blank,services:[service],chatId:service.id,embeddingId:service.embedModel?service.id:''};
  }catch{return blank}
}
export function saveSettings(config:Settings){
  localStorage.setItem(KEY,JSON.stringify(config));
  window.dispatchEvent(new Event(changed));
}
export function onSettingsChange(callback:()=>void){
  const storage=(e:StorageEvent)=>{if(e.key===KEY || !e.key)callback()};
  window.addEventListener(changed,callback);
  window.addEventListener('storage',storage);
  return ()=>{window.removeEventListener(changed,callback);window.removeEventListener('storage',storage)};
}

export function supportsVectors(s:Service){
  if(s.provider==='anthropic'||/^https?:\/\/api\.deepseek\.com(?:[/:]|$)/i.test(s.baseUrl.trim()))return false;
  // 兼容网关可能只返回对话列表，允许在专用页手填未列出的向量模型。
  return !!s.vectorOnly||!!s.embedModel||!s.models.length||
    s.models.some(m=>m.kind==='embedding'||m.kind==='unknown')||['compat','custom','ollama','lmstudio'].includes(s.preset);
}
// 专用配置始终可编辑。普通服务只有发现向量模型或已有手填 ID 才能复用。
export function vectorCandidate(s:Service){
  return !!s.vectorOnly || (supportsVectors(s) &&
    (!!s.embedModel.trim() || s.models.some(m=>m.kind==='embedding')));
}
export function currentService(config:Settings,role:Purpose){
  return config.services.find(s=>s.enabled && (role==='chat'?!s.vectorOnly:supportsVectors(s)) && s.id===(role==='chat'?config.chatId:config.embeddingId));
}
export function hasEndpoint(s:Service){
  return !!s.baseUrl.trim() && (!!s.apiKey.trim() || ['ollama','lmstudio','custom','compat','messages'].includes(s.preset));
}
export function isConfigured(s:Service|undefined,role:Purpose='chat'):s is Service{
  return !!s && s.enabled && hasEndpoint(s) && (role==='chat'?!s.vectorOnly&&!!s.chatModel.trim():supportsVectors(s)&&!!s.embedModel.trim());
}
export function embeddingKey(service?:Service){
  if(!service)return '';
  const {provider,baseUrl,embedModel,custom}=service;
  return JSON.stringify([provider,baseUrl.trim().replace(/\/+$/,''),embedModel.trim(),custom?.embedPath]);
}
export function modelKind(id:string,meta:Record<string,unknown>={}):Model['kind']{
  const hint=JSON.stringify([meta.type,meta.capabilities,meta.supported_tasks,meta.task,meta.supportedGenerationMethods,meta.architecture],
    (_k,v)=>v===false||v===null?undefined:v).toLowerCase();
  if(/embedding|embedcontent|feature-extraction/.test(hint))return 'embedding';
  if(/chat|generatecontent|text-generation/.test(hint))return 'chat';
  if(/embed|(?:^|[-_/.])(bge|e5|gte|m3e|jina-clip|nomic-bert)(?:[-_/:.]|$)/i.test(id)&&!/rerank/i.test(id))return 'embedding';
  if(/rerank|whisper|tts|transcri|dall-e|image-gen|gpt-image|moderation|realtime|speech|asr|sora|video-gen/i.test(id))return 'other';
  return /chat|instruct|deepseek|qwen|gpt-|kimi|moonshot|claude|mimo|gemini|glm-|doubao/i.test(id)?'chat':'unknown';
}
export function choices(s:Service,role:Purpose){
  if(role==='embedding')return s.models.filter(m=>m.kind==='embedding').map(m=>m.id);
  if(s.vectorOnly)return [];
  return Array.from(new Set([s.chatModel,...s.models.filter(m=>m.kind==='chat'||m.kind==='unknown').map(m=>m.id)].filter(Boolean)));
}
export function listedVision(meta:Record<string,unknown>){
  const caps=meta.capabilities as Record<string,unknown>|undefined;
  const arch=meta.architecture as Record<string,unknown>|undefined;
  const input=meta.input_modalities??arch?.input_modalities??meta.modalities;
  if(Array.isArray(input))return input.includes('image')||input.includes('vision');
  for(const flag of [meta.vision,meta.supports_vision,caps?.vision,caps?.image_input]){
    if(typeof flag==='boolean')return flag;
  }
  if(Array.isArray(caps)&&(caps.includes('vision')||caps.includes('image')))return true;
}
export function visionEnabled(s:Service){
  const model=s.chatModel.trim();
  if(s.custom&&!s.custom.chatBody.includes('{{image}}')&&!s.custom.chatBody.includes('{{images}}'))return false;
  return s.visionByModel?.[model]??s.models.find(m=>m.id===model)?.vision??
    (/vision|(?:^|[-_/])vl(?:[-_/:]|$)|llava|gemma-?3[:.-]|gpt-4o|gpt-4\.1|gpt-5|gemini-[23]|claude-(?:3|sonnet|opus|haiku)/i.test(model)
    &&!/text-only|audio|tts|embedding/i.test(model)?true:undefined);
}

import {PromptSettings} from './readingTools';
import { startActivity,useActivities } from './activity';
import { indexedSourceCount } from './vectorStore';
import { useCanvasStore } from '../store/canvasStore';
import { useEffect, useRef, useState } from 'react';
import { useEscape } from '../canvas/escape';
import { chat,discover,embed } from './aiClient';
import { choices,embeddingKey,supportsVectors,vectorCandidate,hasEndpoint,isConfigured,loadSettings,makeService,presets,saveSettings,
  type Service,type Settings,type Purpose,type templateDefaults } from './services';
import './services.css';

const sections=[...new Set(presets.map(p=>p.section))];
const protocolNames={'openai-compatible':'OpenAI 兼容',anthropic:'Claude Messages',ollama:'Ollama',custom:'自定义 JSON'};
const customLabels:Record<keyof typeof templateDefaults,string>={
  headers:'请求头 JSON',chatPath:'对话路径',chatBody:'对话请求体',chatResult:'回答路径',
  embedPath:'向量路径',embedBody:'向量请求体',embedResult:'向量结果路径',
  listPath:'模型列表路径',listResult:'模型 ID 路径',
};

function icon(id:string){
  return <i className="service-icon" data-brand={id}>{presets.find(p=>p.id===id)?.symbol??'+'}</i>;
}
function serviceOrigin(value:string){
  try{return new URL(value).origin}catch{return ''}
}

function IndexStatus({space}:{space:string}){
  const blocks=useCanvasStore(s=>s.blocks);
  const lastWrite=useActivities(s=>s.entries.find(e=>e.activity.written)?.activity.id);
  const [status,setStatus]=useState('');
  useEffect(()=>{
    let current=true;
    setStatus('');
    const ids=blocks.filter(b=>b.kind==='ai-source'||b.kind==='quote').map(b=>b.id);
    const timer=setTimeout(()=>{
      indexedSourceCount(ids,space).then(count=>{
        if(current)setStatus(count?'本画布已有 '+count+' 份材料使用此模型建立了向量索引。':'本画布暂无此模型的向量索引。');
      }).catch(()=>{if(current)setStatus('无法读取本地索引状态。')});
    },100);
    return ()=>{current=false;clearTimeout(timer)};
  },[space,blocks,lastWrite]);
  return <p data-index-status>{status||'正在检查本地索引…'}</p>;
}

function Connection({service,compact,children}:{service:Service;compact:boolean;children:React.ReactNode}){
  const [expanded]=useState(!service.enabled||!hasEndpoint(service)||!service.embedModel);
  return compact?<details className="service-credentials" open={expanded}>
    <summary>服务连接 · {service.name}</summary>{children}
  </details>:<div className="service-basic">{children}</div>;
}

export function SettingsPanel({onClose}:{onClose:()=>void}){
  const [config,update]=useState(loadSettings);
  const first=config.services.find(s=>s.id===config.chatId)??config.services[0];
  const [page,show]=useState(first?.vectorOnly?'vector':first?.id||'add');
  const [target,setTarget]=useState(first?.vectorOnly?first.id:'');
  const vector=page==='vector',addingVector=page==='vector-add';
  const profiles=config.services.filter(s=>!s.vectorOnly);
  const vectors=config.services.filter(s=>vectorCandidate(s)||(vector&&target===s.id));
  const activeVector=vectors.find(s=>s.id===config.embeddingId);
  const [message,report]=useState('');
  const [error,fail]=useState('');
  const [busy,setBusy]=useState('');
  const req=useRef<AbortController|null>(null);
  const box=useRef<HTMLDialogElement>(null);
  const service=config.services.find(s=>s.id===(vector?target:page));
  const preset=presets.find(p=>p.id===service?.preset);
  useEscape(true,105,onClose,'other');
  useEffect(()=>{
    const el=box.current!;
    el.showModal();
    return ()=>{req.current?.abort();el.close()};
  },[]);
  function stop(){
    req.current?.abort();req.current=null;
    setBusy('');report('');fail('');
  }
  function go(id:string){stop();show(id)}
  function openVector(id?:string){
    setTarget(id??activeVector?.id??vectors.find(s=>s.vectorOnly)?.id??vectors[0]?.id??'');
    go('vector');
  }
  function patch(changes:Partial<Settings>){
    stop();update(old=>({...old,...changes}));
  }
  function edit(changes:Partial<Service>){
    if(!service)return;
    stop();
    update(old=>({...old,services:old.services.map(s=>s.id===service.id?{...s,...changes}:s)}));
  }
  function add(p:typeof presets[number]){
    const item=makeService(p);
    const count=config.services.filter(s=>s.preset===p.id).length;
    if(count)item.name+=' '+(count+1);
    if(addingVector){item.vectorOnly=true;item.name+=' · 向量'}
    patch({services:[...config.services,item]});
    if(addingVector)openVector(item.id);else go(item.id);
  }
  async function check(kind:Purpose|'list'){
    if(!service || busy)return;
    stop();
    const ctrl=new AbortController();
    req.current=ctrl;
    setBusy(kind);
    const trace=kind==='list'?undefined:startActivity(kind==='chat'?'对话测试':'向量测试','等待接口响应');
    try{
      if(kind==='list'){
        const discovered=await discover(service,ctrl.signal);
        if(ctrl.signal.aborted)return;
        const embeddings=discovered.filter(m=>m.kind==='embedding');
        const models=service.vectorOnly?embeddings:vector?
          [...service.models.filter(m=>m.kind!=='embedding'),...embeddings]:discovered;
        const chatModel=service.chatModel||(vector?'':models.find(m=>m.kind==='chat')?.id||models.find(m=>m.kind==='unknown')?.id||'');
        const embedModel=service.embedModel||(supportsVectors({...service,models})?embeddings[0]?.id:'')||'';
        update(old=>({...old,services:old.services.map(s=>s.id===service.id?{...s,models,chatModel,embedModel}:s)}));
        if(vector)report(embeddings.length?`已识别 ${embeddings.length} 个向量模型。`:'未识别到向量模型，可手动填写向量模型 ID。');
        else report(`已读取 ${models.length} 个模型。保存前请核对模型 ID。`);
      }else if(kind==='chat'){
        const text=await chat('请只回复 OK。',service,ctrl.signal,trace);
        if(!ctrl.signal.aborted)report('对话已连通 · '+text.slice(0,48));
      }else{
        const [vec]=await embed(['连接测试'],service,ctrl.signal,trace);
        if(!ctrl.signal.aborted)report('向量已连通 · '+vec.length+' 维');
      }
      trace?.finish(ctrl.signal.aborted?'已停止':'完成');
    }catch(e){
      trace?.finish(ctrl.signal.aborted?'已停止':'失败');
      if(!ctrl.signal.aborted)fail((e as Error).message+(kind==='list'?' 可直接填写模型 ID。':''));
    }finally{
      if(req.current===ctrl){req.current=null;setBusy('')}
    }
  }
  function save(){
    if(service?.enabled && hasEndpoint(service) && (service.vectorOnly||!service.chatModel.trim()) && (!supportsVectors(service)||!service.embedModel.trim())){
      if(!service.models.length && !error && !message && preset?.url && serviceOrigin(service.baseUrl)===serviceOrigin(preset.url)){
        void check('list');
      }else fail('请先选择或填写模型 ID，暂时不用可以取消勾选「启用」。');
      return;
    }
    const services=config.services.map(s=>({...s,name:s.name.trim()||'未命名服务',apiKey:s.apiKey.trim(),
      baseUrl:s.baseUrl.trim(),chatModel:s.chatModel.trim(),embedModel:s.embedModel.trim()}));
    const current=services.find(s=>s.id===config.chatId && isConfigured(s));
    const chatId=current?.id||services.find(s=>isConfigured(s))?.id||'';
    const embeddingId=config.embeddingId;
    if(embeddingId&&!services.find(s=>s.id===embeddingId&&isConfigured(s,'embedding'))){
      fail('请先填好已启用的向量服务，或在「向量检索」中关闭语义检索。');return;
    }
    for(const s of services){
      if(s.enabled && !serviceOrigin(s.baseUrl)){
        fail('请补全「'+s.name+'」的接口地址，或先停用该服务。');return;
      }
      if(s.enabled && s.custom){
        try{for(const body of [s.custom.headers,...(s.vectorOnly?[]:[s.custom.chatBody]),s.custom.embedBody])JSON.parse(body)}
        catch{fail('请检查「'+s.name+'」的请求头和请求体 JSON。');return}
      }
    }
    try{
      saveSettings({...config,services,chatId,autoQuotes:!!embeddingId&&config.autoQuotes});
      onClose();
    }catch{fail('浏览器无法保存设置。请检查本地存储空间。')}
  }
  function modelField(s:Service,role:Purpose){
    const isChat=role==='chat', field=isChat?'chatModel':'embedModel';
    const value=s[field], options=choices(s,role);
    const active=isChat?config.chatId===s.id:config.embeddingId===s.id;
    return <div className="service-field">
      <div className="service-label">
        <label htmlFor={field}>{isChat?'对话模型':'向量模型'}</label>
        <label className="service-check">
          <input type="checkbox" checked={active} disabled={!active&&!isConfigured(s,role)}
            onChange={e=>patch(isChat?{chatId:e.target.checked?s.id:''}:{embeddingId:e.target.checked?s.id:'',autoQuotes:false})}/>
          {isChat?'默认对话':'启用语义检索'}
        </label>
      </div>
      <div className="service-row">
        <input id={field} placeholder={isChat?'选择模型或输入模型 ID':'选择或输入向量模型 ID'} value={value}
          onChange={e=>edit({[field]:e.target.value})} autoComplete="off"/>
        {!!s.models.length && !!options.length&&<select id={field+'-choices'} className="service-pick" aria-label={isChat?'选择对话模型':'选择向量模型'} value=""
          onChange={e=>{if(e.target.value)edit({[field]:e.target.value})}}>
          <option disabled value="">列表</option>
          {options.map(id=><option key={id} value={id}>{id}</option>)}
        </select>}
        <button type="button" disabled={!!busy||!isConfigured(s,role)} onClick={()=>void check(role)}
          title="发送一条很短的测试请求，可能产生费用">{busy===role?'测试中…':'测试'}</button>
      </div>
    </div>
  }
  const chats=config.services.filter(s=>isConfigured(s));
  const vectorLink=<button className="vector-link" data-vector onClick={()=>openVector()}>
    向量检索<span>{activeVector?activeVector.name+' · '+activeVector.embedModel:'使用已有服务或添加专用服务'}</span> →</button>;
  return <dialog className="ai-settings service-dialog" ref={box} aria-label="模型服务"
    onCancel={e=>{e.preventDefault();onClose()}} onKeyDown={e=>e.stopPropagation()}>
    <header className="ai-settings-title">模型服务<button aria-label="关闭模型设置" onClick={onClose}>×</button></header>
    <div className="service-layout">
      <nav>
        <button className={page==='roles'?'current':''} onClick={()=>go('roles')} data-roles>⇄　模型用途</button>
        <button className={vector||addingVector?'current':''} data-vector-settings onClick={()=>openVector()}>◎　向量检索</button>
        <button className={page==='prompts'?'current':''} data-prompts onClick={()=>go('prompts')}>✎　共读提示词</button>
        <div className="service-nav-label">对话服务</div>
        <div className="service-profiles">
          {profiles.map(s=><button key={s.id} className={page===s.id?'current':''} onClick={()=>go(s.id)}>
            {icon(s.preset)}<span>{s.name||'未命名服务'}</span>
            <small>{!s.enabled?'停用':config.chatId===s.id?'默认':''}</small>
          </button>)}
          {!profiles.length&&<p>尚未添加对话服务</p>}
        </div>
        <button className={page==='add'?'current':''} data-add onClick={()=>go('add')}>＋　添加服务</button>
      </nav>
      <section key={page}>
        {page==='prompts'&&<PromptSettings settings={config} save={prompts=>patch({prompts})}/>}
        {(page==='add'||addingVector)&&<>
          <div className="service-label"><h2>{addingVector?'添加向量服务':'添加服务'}</h2>
            {addingVector&&<button onClick={()=>openVector()}>返回向量检索</button>}
          </div>
          {addingVector?<p>只用于向量检索，不加入对话模型列表。也可返回使用已有服务。</p>:vectorLink}
          {sections.map(section=><div key={section} className="service-section">
            <h3>{section}</h3>
            <div className="service-presets">{presets.filter(p=>p.section===section&&(!addingVector||(p.provider!=='anthropic'&&p.id!=='deepseek'))).map(p=>
              <button key={p.id} data-preset={p.id} onClick={()=>add(p)}>{icon(p.id)}{p.name}</button>)}</div>
          </div>)}
        </>}
        {page==='roles'&&<>
          <h2>模型用途</h2>
          <p>对话和检索可以使用不同服务。切换对话模型会保留原向量索引。</p>
          <label>默认对话
            <select value={config.chatId||chats[0]?.id||''} onChange={e=>patch({chatId:e.target.value})}>
              {!chats.length&&<option value="">先添加对话服务</option>}
              {chats.map(s=><option value={s.id} key={s.id}>{s.name} · {s.chatModel}</option>)}
            </select>
          </label>
          <p>沿线生成只使用对话模型。可以在提示词框中临时切换。</p>
          <h3>材料检索</h3>
          {vectorLink}
          <p>{activeVector?'换向量模型后，双击数据源重建索引。':'目前只用本地关键词，未启用语义检索。'}</p>
        </>}
        {vector&&<>
          <div className="service-label"><h2>向量检索</h2>
            <button data-new-vector onClick={()=>go('vector-add')}>＋ 新增向量服务</button></div>
          <p>{activeVector?'当前使用 '+activeVector.name+' · '+activeVector.embedModel:'当前使用本地关键词，语义检索未启用。'}</p>
          {vectors.length>1&&<label>向量服务
            <select data-retrieval value={target} onChange={e=>openVector(e.target.value)}>
              {vectors.map(s=><option key={s.id} value={s.id}>{s.name}{!s.enabled?' · 已停用':''}</option>)}
            </select>
          </label>}
          {!vectors.length&&<p>还没有可用的向量服务。可添加本地 Ollama 或支持向量的兼容接口。</p>}
        </>}
        {service&&<div className="service-editor" key={service.id}>
          {vector&&<>
            {modelField(service,'embedding')}
            {service.embedModel.trim()&&service.baseUrl.trim()&&<IndexStatus space={embeddingKey(service)}/>}
            {config.embeddingId===service.id&&<label className="service-check"><input type="checkbox" checked={config.autoQuotes}
              onChange={e=>patch({autoQuotes:e.target.checked})}/>新建引文时自动将摘录和书名发送给向量服务</label>}
            <p>启用后，Alt 拖入的材料和检索词会发给向量服务，可能计费。双击数据源可重建索引。沿线生成不调用向量模型。</p>
          </>}
          <Connection service={service} compact={vector}>
            <div className="service-label"><h2>{preset?.name} <small>{protocolNames[service.provider]}</small></h2>
              <label className="service-check"><input type="checkbox" checked={service.enabled}
                onChange={e=>{edit({enabled:e.target.checked});if(!e.target.checked)patch({
                  ...(service.id===config.chatId?{chatId:''}:{}),...(service.id===config.embeddingId?{embeddingId:'',autoQuotes:false}:{})})}}/>启用</label>
            </div>
          <label>显示名称<input value={service.name} onChange={e=>edit({name:e.target.value})}/></label>
          <label>接口地址<input data-base value={service.baseUrl} placeholder="https://example.com/v1" autoComplete="off" spellCheck={false}
            onChange={e=>{
              const baseUrl=e.target.value;
              const same=serviceOrigin(baseUrl)===serviceOrigin(service.baseUrl);
              edit({baseUrl,models:[],...(!same?{apiKey:''}:{})});
            }}/></label>
          <div className="service-field"><label htmlFor="service-key">API Key{['ollama','lmstudio'].includes(service.preset)?' · 可留空':''}</label>
            <div className="service-row">
              <input type="password" id="service-key" autoComplete="new-password" value={service.apiKey}
                onChange={e=>edit({apiKey:e.target.value,models:[]})}
                onBlur={e=>{
                  if(!busy && !service.models.length && service.apiKey.trim() && preset?.url &&
                    serviceOrigin(service.baseUrl)===serviceOrigin(preset.url) &&
                    !(e.relatedTarget as Element|null)?.closest('button'))void check('list');
                }}/>
              {!vector&&<button data-discover disabled={!!busy||!hasEndpoint(service)}
                onClick={()=>void check('list')}>{busy==='list'?'识别中…':'识别模型'}</button>}
            </div>
          </div>
          </Connection>
          {!vector&&modelField(service,'chat')}
          {!vector&&service.chatModel.trim()&&<label>当前模型的图片输入
            <select aria-label="图片输入能力" value={String(service.visionByModel?.[service.chatModel.trim()]??'auto')} onChange={e=>{
              const map={...service.visionByModel},name=service.chatModel.trim();
              if(e.target.value==='auto')delete map[name];else map[name]=e.target.value==='true';
              edit({visionByModel:map});
            }}>
              <option value="auto">自动识别</option><option value="true">支持图片</option><option value="false">仅文字</option>
            </select>
          </label>}
          {!vector&&vectorCandidate(service)&&
            <button className="vector-link" data-edit-vector onClick={()=>openVector(service.id)}>向量检索
              <span>{service.embedModel} · {config.embeddingId===service.id?'已启用':'未启用'}</span> →</button>}
          {vector&&<div className="service-notes service-label">
            <p>识别只读取列表，测试会调用模型。</p>
            <button data-vector-discover disabled={!!busy||!hasEndpoint(service)} onClick={()=>void check('list')}>{busy==='list'?'识别中…':'识别向量模型'}</button>
          </div>}
          {service.custom&&<details className="service-advanced"><summary>自定义请求与响应</summary>
            <p>请求头使用 {'{{key}}'}，请求体使用 {'{{model}}'}、{'{{prompt}}'} 或 {'{{input}}'}。变量放在双引号内，input 代表文本数组。识图模板可用 {'{{image}}'} 接收单张 PNG 数据网址，或用 {'{{images}}'} 接收多张数据网址数组。响应路径用点分隔，* 遍历数组。</p>
            {(Object.keys(customLabels) as (keyof typeof templateDefaults)[]).filter(k=>!k.startsWith(vector?'chat':'embed')).map(k=>
              <label key={k}>{customLabels[k]}
                <textarea rows={k.endsWith('Body')?3:1} data-template={k} value={service.custom![k]} spellCheck={false}
                  onChange={e=>edit({custom:{...service.custom!,[k]:e.target.value}})}/>
              </label>)}
          </details>}
          {(!vector||service.vectorOnly)&&<div className="service-label service-notes">
            <p>{!vector&&'识别仅读取模型列表。测试会发送短请求，可能计费。'}</p>
            <button className="remove-service" onClick={()=>{
              if(!window.confirm('移除这份服务配置？保存后生效。'))return;
              patch({services:config.services.filter(s=>s!==service),chatId:config.chatId===service.id?'':config.chatId,
                ...(config.embeddingId===service.id?{embeddingId:'',autoQuotes:false}:{})});go('add');
            }}>移除服务</button>
          </div>}
        </div>}
      </section>
    </div>
    <footer>
      <span role="status" className={error?'error':''}>{error||message||'密钥仅存于当前浏览器，不会写入画布文件。'}</span>
      {busy?<button onClick={stop}>停止</button>:<button className="service-save" onClick={save}>保存设置</button>}
    </footer>
  </dialog>;
}

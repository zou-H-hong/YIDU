import {useEffect,useState} from 'react';
import {useLibrary} from '../storage/useAutosave';
import {useActivities,type Activity} from './activity';
import './activity.css';

function Elapsed({row}:{row:Activity}){
  const [now,tick]=useState(Date.now);
  useEffect(()=>{
    if(row.result)return;
    const timer=setInterval(()=>tick(Date.now()),1000);
    return ()=>clearInterval(timer);
  },[row.result]);
  const ms=row.elapsed??Math.max(0,now-row.started);
  return <time>{row.result?(ms<100?'小于 0.1':(ms/1000).toFixed(1)):Math.floor(ms/1000)} 秒</time>;
}

export function Progress({row}:{row:Activity}){
  return <div className="ai-progress" role="status">
    <div><strong>{row.stage}</strong><span>{row.chat?.model??row.embedding?.model}</span><Elapsed row={row}/></div>
    <div className="ai-track" aria-hidden="true"/>
  </div>;
}

function useRecent(){
  const active=useLibrary(s=>s.active);
  return useActivities(s=>s.entries).filter(e=>e.canvas===active).map(e=>e.activity);
}

export function BackgroundProgress(){
  const row=useRecent().find(r=>!r.result && (r.task==='AI 连线'||r.task==='材料索引'));
  return row?<div className="ai-background"><Progress key={row.id} row={row}/></div>:null;
}

export function ActivityDetails({row,history=false}:{row?:Activity;history?:boolean}){
  if(!row)return <small className="ai-legacy">旧回答未记录耗时、请求次数和向量库读写情况。</small>;
  function model(call:Activity['chat']){
    return call?<>{call.service} · {call.model} × {call.count}
      {call.reported&&<div>接口返回 · {call.reported}</div>}</>:'未调用';
  }
  return <details className="ai-trace">
    <summary>{history?new Date(row.started).toLocaleTimeString('zh-CN',{hour12:false})+'　'+row.task:'调用详情'}
      {' · '}{row.result??'进行中'} · <Elapsed row={row}/></summary>
    <dl>
      {row.result!=='完成'&&<><dt>阶段</dt><dd>{row.stage}</dd></>}
      {row.sources!==undefined&&<><dt>材料</dt><dd>{row.sources} {row.task==='画布提问'||row.task==='侧栏提问'||row.task==='沿线生成'?'项引用':'个片段'}{row.search&&' · '+row.search}</dd></>}
      {!!row.passages&&<><dt>原文</dt><dd>{row.passages} 个节选</dd></>}
      <dt>对话</dt><dd>{model(row.chat)}</dd>
      <dt>向量</dt><dd>{model(row.embedding)}</dd>
      <dt>向量库</dt><dd>{row.written?'已写入 '+row.written+' 个片段':row.result?'未写入':'尚未写入'}</dd>
    </dl>
  </details>;
}

export function RecentActivity(){
  const recent=useRecent();
  if(!recent.length)return null;
  return <details className="ai-recent">
    <summary>本次会话 · 调用记录（{recent.length}）</summary>
    {recent.map(row=><ActivityDetails key={row.id} row={row} history/>)}
  </details>;
}

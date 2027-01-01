import {useEffect,useRef,useState} from 'react';
import {askText} from '../utils/askText';
import {useEscape} from '../canvas/escape';
import type {AnswerBlock} from './branch';

export function CopyQuestion({text}:{text:string}){
  const [copied,setCopied]=useState(false);
  const timer=useRef<number|undefined>(undefined);
  useEffect(()=>()=>window.clearTimeout(timer.current),[]);
  async function copy(){
    try{
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.clearTimeout(timer.current);
      timer.current=window.setTimeout(()=>setCopied(false),1500);
    }catch{await askText('复制问题',text,true)}
  }
  return <button type="button" className="question-copy" title={copied?'已复制':'复制问题'}
    aria-label={copied?'已复制':'复制问题'} onClick={()=>void copy()}>
    <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      {copied?<path d="m3 10 5 5 9-10"/>:<><rect x="6" y="3" width="11" height="11" rx="2"/><path d="M3 6v9q0 2 2 2h9"/></>}
    </svg>
  </button>;
}

// 原问题留在卡片头部，正文编辑、复制回答和再次引用时只取编辑器里的内容。
export function AnswerHeader({generation}:{generation:AnswerBlock['generation']}){
  const [expanded,expand]=useState(false);
  const ref=useRef<HTMLDivElement>(null);
  useEscape(expanded,36,()=>{
    if(!ref.current?.contains(document.activeElement))return false;
    expand(false);
  });
  return <div className="answer-tag" ref={ref}>
    <span>✦ AI</span><b>{generation.bookmark.label}</b>
    <button type="button" className="answer-prompt" aria-expanded={expanded}
      title={generation.prompt} onClick={()=>expand(!expanded)}>{generation.prompt}</button>
    <CopyQuestion text={generation.prompt}/>
  </div>;
}

import {capture,panel as openKB,isCard} from '../knowledge/library';
import {useLayoutEffect,useState} from 'react';
import {useCanvasStore} from '../store/canvasStore';
import {useLibrary} from '../storage/useAutosave';
import {useEscape} from '../canvas/escape';
import {docText} from '../canvas/duplicate';
import type {AnswerBlock} from './branch';
import {hold,pickKey,restoreShelf,useHeld,type Picked} from './holding';
import {associatePrompt,anotherPrompt,associationContext,associationInstructions,selectionPicks} from './association';
import {pinAnswer,useGeneration} from './useGeneration';
import {visionEnabled} from './services';
import {VisionWarning} from './readingTools';
import {Progress} from './ActivityView';
import './association.css';

type Props={
  settings:()=>void;
  discuss:(answer:AnswerBlock)=>boolean;
  model?:string;
  disabled:boolean;
};
export function AssociationBar({settings,discuss,model,disabled}:Props){
  const canvas=useLibrary(s=>s.active);
  useLayoutEffect(()=>restoreShelf(canvas),[canvas]);
  const held=useHeld();
  const selection=useCanvasStore(s=>s.selection);
  const editing=useCanvasStore(s=>s.editingBlockId);
  const blocks=useCanvasStore(s=>s.blocks);
  const picks=editing?[]:selectionPicks(selection,blocks);
  const pickedIds=new Set(picks.map(p=>p.id));
  const selectedBlocks=blocks.filter(b=>pickedIds.has(b.id));
  const canStart=picks.length>0&&(selection.type==='group'||selection.type==='block'&&(selection.fromMarquee||picks.length>1));
  const stored=new Set(held.map(pickKey));
  const added=picks.filter(p=>!stored.has(pickKey(p)));
  const [panel,open]=useState<'result'>();
  const [sources,setSources]=useState<Picked[]>([]);
  const [answer,show]=useState<AnswerBlock>();
  const [question,ask]=useState('');
  const {pending,error,setError,warning,dismiss,config,models,pick,send,stop}=useGeneration(settings,true,model);
  const close=()=>{stop();open(undefined);show(undefined);setError('');dismiss()};
  useEscape(!!panel,79,()=>{if(pending)stop();else close()});
  function run(refs:Picked[],prompt:string,previous=''){
    if(!refs.length||pending)return;
    setSources(refs);ask(prompt);open('result');setError('');
    if(!previous)show(undefined);
    if(!config){settings();return}
    try{
      const {items,images,context}=associationContext(refs,!!visionEnabled(config));
      const custom=prompt!==associatePrompt&&prompt!==anotherPrompt;
      void send({items,mode:'local',prompt,association:{images,show,instruction:associationInstructions(context,previous,custom)}});
    }catch(e){setError(e instanceof Error?e.message:'无法读取所选材料。')}
  }
  const result=panel==='result';
  const body=answer?docText(answer.doc):'';
  if(disabled||(!panel&&!picks.length))return null;
  return <div className="association-bar" onPointerDown={e=>e.stopPropagation()}
    onClick={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()} onWheel={e=>e.stopPropagation()}>
    <VisionWarning message={warning} dismiss={dismiss}/>
    {result&&<section className="association-pop association-result" aria-label="联想结果">
      <header><strong>联想 · {sources.length} 项</strong>
        {config?<select aria-label="联想模型" disabled={!!pending} value={JSON.stringify([config.id,config.chatModel])}
          onChange={e=>pick(e.target.value)}>
          {models.map(m=><option key={m.key} value={m.key}>{m.service.name} · {m.service.chatModel}</option>)}
        </select>:<button onClick={settings}>设置模型</button>}
        <button aria-label="关闭联想" onClick={close}>×</button>
      </header>
      {answer&&<div className="association-body">{body}</div>}
      {pending&&<Progress row={pending}/>}
      {error&&<div role="alert">{error}</div>}
      <footer>
        {pending?<button onClick={stop}>停止生成</button>:<>
          {answer?<><button onClick={()=>run(sources,anotherPrompt,body)}>换个角度</button>
            <button onClick={()=>{if(discuss(answer))close();else setError('请等待侧栏回答完成。')}}>深入讨论</button>
            <button className="primary" onClick={()=>{if(pinAnswer(answer))close()}}>放到画布</button></>:
            <button className="primary" onClick={()=>run(sources,question)}>开始联想</button>}
        </>}
      </footer>
    </section>}
    {!result&&<>
      {!!picks.length&&<button className="hold-picks" disabled={!added.length} title="把当前选择加入暂存书签"
        onClick={()=>{hold(added);open(undefined)}}>{added.length?'暂存':'已暂存'}</button>}
      {selectedBlocks.some(b=>b.kind!=='image')&&(selectedBlocks.every(isCard)?
        <button onClick={()=>openKB('browse')}>查看出处</button>:
        <button onClick={()=>capture(picks)}>收入知识库</button>)}
      {canStart&&<button className="associate" title={'只联想当前选择，使用 '+(config?.chatModel??'默认模型')}
        onClick={()=>run(picks,associatePrompt)}>联想</button>}
    </>}
  </div>;
}

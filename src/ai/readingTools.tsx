import {useState,useRef,useEffect} from 'react';
import type {Settings} from './services';

export const tools={
  normal:['直接回答','你是安静的共读助手。先给直接、简明的回答，按需说明理由。只回应当前问题，除非用户提出，不主动扩展、布置任务、推荐书或追问。'],
  guide:['阅读导引','根据所给材料，提炼作者要解决的问题、论证顺序与值得细读的段落。只就可见章节概括，不把节选当全书。'],
  author:['作者与背景','介绍作者的身份和关键观点，说明写作处境与回应的争论。把材料中明确的信息和背景常识分开。不确定的版本、年代、出处请留空，不声称已联网。'],
  card:['概念卡','提炼最关键的概念。给出一句话定义、原文语境、贴近日常的例子和一个易混概念。仅在有原文时摘引原句，指出来源。每个概念独立成段，标题单独一行写成「## 概念名称」，正文不用二级标题。'],
  people:['人物卡','选出问题涉及的重要人物，说明身份、代表观点、在材料中的作用和人物之间的关系。不虚构生平或著作。每个人物独立成段，标题单独一行写成「## 人名」，正文不用二级标题。'],
  links:['关联概念','从材料中提取相关概念，按主题组织。用一句话解释各概念，并指出两两之间的因果、对照或包含关系，标明依据和推断。'],
  example:['举个例子','选一个熟悉的日常情境，逐步对照材料里的抽象概念，再指出例子不适用的地方。'],
  diagram:['SVG 图解','用一幅极简小品把材料里的一种张力画出来。让方向、距离、收束或回转本身表达意思。实线是主走向，虚线是另一条路，金色只强调转折或关键处。只用两到四个具体短词点题。说明为什么这幅图能帮助理解，并用一句有画面感的话帮助记忆。']
} as const;
export type Approach=keyof typeof tools;
export type Prompts=Partial<Record<Approach,string>>;
export function instructions(choice:Approach,settings:Settings){
  const prompt=(id:Approach)=>settings.prompts?.[id]?.trim()||tools[id][1];
  return [prompt('normal'),choice==='normal'?'':prompt(choice),choice==='diagram'?
    '只返回 JSON，不输出 SVG 或代码围栏。例 {"kind":"contrast","labels":["小麦扩张","农人受累","驯化"],"explanation":"同一场驯化让两方走向相反的结果。","memory":"麦穗向上，人弯下腰。"}。依据材料另选内容。kind 和 labels 顺序约定如下。contrast 分岔 [上行,下行,共同起点]。cycle 回环 [起因,反作用,循环核心,可选出路]。confluence 汇流 [融合点,推动力,方向,可选输入]。narrow 瓶颈 [输入,输出,限制]。chain 变化过程 [起点,经过,终点]。tree 分支 [根源,主支,旁支]。每个标签优先 2 到 4 字，最多 7 字，至少两项，末项可省略。无法输出 JSON 时，单独一行用 → 分隔有顺序关系的短标签，下一行写解释。':''].filter(Boolean).join('\n');
}
const ids=Object.keys(tools) as Approach[];
// 只在用户选择建议或明确提出请求时启用对应提示词。建议本地生成。
export const steps={
  guide:'先做一份阅读导引，告诉我从哪里读起',
  author:'介绍作者与背景，解释这篇文章为何写成',
  card:'把核心观点整理成概念卡',
  people:'整理人物卡，说明他们的关系和立场',
  links:'梳理关联概念，找出它们的区别',
  example:'举一个具体例子解释这个观点',
  diagram:'用一幅图解画出其中的关系',
  normal:'把这段回答提炼成三个要点',
};
export function readingIntent(text:string):Approach{
  const query=text.trim().slice(0,200);
  for(const key of ids)if(query===steps[key]||query===tools[key][0]||query.startsWith(steps[key]))return key;
  if(/不要|无需|别做|不需要|是什么|什么意思/.test(query))return 'normal';
  if(/^(?:请|帮我|试着|能否|可以|给我|先|做|制作|生成|整理|画|画出|来|用|一张|一份|一个|一幅|一些|几张|个|成|这本书的|这篇文章的|一下|的|\s)*(?:SVG\s*)?图解/i.test(query))return 'diagram';
  if(/^(?:请|帮我)?整理(?:这本书|这篇文章|这段话|这份文稿)(?:涉及|提到|出现)?的?(?:主要|关键|核心)?人物[。！]?$/.test(query))return 'people';
  if(/^(?:请|帮我|做|写|生成|整理|制作|给我|来|一张|一份|一套|几张|个|一个|阅读|这本书的|一下|的|\s)*(人物卡|概念卡|阅读导引|阅读引导|作者与背景|关联概念|举个例子)/.test(query)){
    return ids.find(key=>query.includes(tools[key][0]))??'guide';
  }
  return 'normal';
}
export function savesReading(choice:Approach){
  return ['guide','author','people','card','links'].includes(choice);
}
export function nextSteps(text:string,previous?:string,prompt=''){
  const people=/人物|主人公|主角|传记|生平|角色|小说|他和她|出身|家族|登场|师生/.test(text);
  const relations=/因果|关系|循环|对照|冲突|转折|相互|对比|分化|过程|导致/.test(text);
  const concept=/定义|概念|指的是|意指|理论|核心|意味着/.test(text);
  const order:Approach[]=previous===tools.guide[0]?[people?'people':'card','author']:
    previous===tools.card[0]?['links','example']:
    previous===tools.people[0]?['diagram','example']:
    previous===tools.author[0]?['guide','card']:
    previous===tools.links[0]?['diagram','example']:
    previous===tools.diagram[0]?['example','links']:
    previous===tools.example[0]?['card','links']:
    [people?'people':concept?'card':relations?'diagram':'normal',relations?'diagram':concept?'links':'example'];
  return [...new Set<Approach>([...order,'example','normal'])].filter(id=>tools[id][0]!==previous&&steps[id]!==prompt).slice(0,2);
}
export function PromptSettings({settings,save}:{settings:Settings;save:(prompts:Prompts)=>void}){
  const [choice,set]=useState<Approach>('normal');
  const values=settings.prompts??{};
  const reset=()=>{const updated={...values};delete updated[choice];save(updated)};
  return <>
    <h2>共读提示词</h2>
    <p>默认直接回答。点击侧栏建议或直接输入「概念卡」「图解」等要求，仅对本次提问生效。点击建议会直接发送，导入文档时不会调用模型。基础提示词对全部方式生效。</p>
    <label>编辑方式<select aria-label="编辑共读方式" value={choice} onChange={e=>set(e.target.value as Approach)}>
      {ids.map(k=><option value={k} key={k}>{k==='normal'?'基础 · 直接回答':tools[k][0]}</option>)}
    </select></label>
    <label>提示词<textarea className="prompt-editor" rows={8} value={values[choice]??tools[choice][1]}
      onChange={e=>save({...values,[choice]:e.target.value})}/></label>
    <div className="service-label"><span>{values[choice]?.trim()?'已自定义':'使用默认提示词'}</span>
      <button data-reset-prompt onClick={reset}>恢复此项默认</button></div>
    {choice==='diagram'&&<p>模型只需描述关系。画布自动补充输出格式，生成可下载的 SVG 图形。</p>}
  </>;
}
export function VisionWarning({message,dismiss}:{message:string;dismiss:()=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const dialog=ref.current;
    if(message)dialog?.showModal();
    return ()=>dialog?.close();
  },[message]);
  if(!message)return null;
  return <dialog ref={ref} onPointerDown={e=>e.stopPropagation()} className="vision-warning" aria-label="图片输入提示"
    onCancel={e=>{e.preventDefault();dismiss()}} onKeyDown={e=>e.stopPropagation()}>
    <strong>这次引用包含图形</strong>
    <p>{message}</p><button type="button" onClick={dismiss}>返回提问</button>
  </dialog>;
}

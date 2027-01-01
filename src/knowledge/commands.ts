import {fromBlock} from '../ai/branch';
import {useCanvasStore} from '../store/canvasStore';
import {useLibrary} from '../storage/useAutosave';
import {capture,panel,useKB} from './library';
import {referenceRow} from './navigation';

// 只解析明确的本地操作，不把生成的文本当成命令。写入始终经由收录预览。
export function knowledgeCommand(input:string,ids:string[],selection:string[],report:(s:string)=>void){
  const query=input.trim();
  const search=query.match(/^(?:请|帮我)?(?:搜索|查找|查询|看看|打开)(?:我的)?知识库(?:里|中|内)?的?[\s：:]*(.*)$/);
  if(search){panel('browse',search[1]);return true}
  const st=useCanvasStore.getState();
  const refs=ids.length?ids:selection.length?selection:st.sidebarAnswers.slice(-1).map(b=>b.id);
  if(/^(?:请|帮我)?(?:看看|查查|找找)?我(?:以前|之前|过去)有没有(?:读|看|写)到?过(?:类似|相似)的(?:观点|内容|笔记)[？?。]?$/.test(query)){
    const text=refs.map(id=>{
      const b=st.getBlock(id)??st.sidebarAnswers.find(a=>a.id===id);
      return b?fromBlock(b).body:referenceRow(id)?.text;
    }).join('\n');
    if(!text.trim())report('请先引用要对照的内容');
    else{
      panel('browse');
      useKB.setState({similar:text.slice(0,1500)});
    }
    return true;
  }
  const assign=query.match(/^(?:请|帮我)?(?:把|将)?(?:这几张|这些|选中的?)(?:卡片|笔记|内容)(?:归到|放到|收到|收入)(?:我的)?[「《]?(.+?)[」》]?画布[。！]?$/);
  if(assign){
    const targets=useLibrary.getState().entries.filter(e=>!e.trashed&&[assign[1],assign[1]+'画布'].includes(e.title));
    const picks=(selection.length?selection:ids).map(id=>({id}));
    if(!picks.length)report('请先选择要归类的内容');
    else if(targets.length!==1)report('没有唯一匹配的画布，请使用「收入知识库」指定目标');
    else capture(picks,'concept',targets[0].id);
    return true;
  }
  if(/^(?:请|帮我)?(?:把|将)?(?:刚才的?|这些|这段|上面)?(?:讨论|回答|内容|笔记|选中内容)?(?:的内容)?(?:整理成|收为|保存为|收入)(?:一张|我的)?(?:认知卡片|知识库)[。！]?$/.test(query)){
    if(refs.length)capture(refs.map(id=>({id})),query.includes('认知')?'insight':'concept');
    else report('请先选择笔记或引用要整理的回答');
    return true;
  }
  return false;
}

// 本地按共同词组排序，用户手动决定把哪些结果带入提问。
export function sharedTerms(text:string){
  const words=new Set<string>();
  for(const m of text.toLowerCase().matchAll(/(?=([\u3400-\u9fff]{2}))|([a-z]{3,})/g))words.add(m[1]??m[2]);
  return words;
}

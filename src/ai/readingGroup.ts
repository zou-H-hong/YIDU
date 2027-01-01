import {useCanvasStore} from '../store/canvasStore';
import type {Block,CanvasGroup,TextBlockData} from '../store/types';
import {getBlockWorldRect} from '../edges/edgeGeometry';
import {docText} from '../canvas/duplicate';
import {newId} from '../utils/id';
import {isAnswer} from './branch';

// 追问从上一条回答回到原始材料。引用相同的一组材料时，沿用同一片共读区。
export function readingRoots(sourceIds:readonly string[],blocks:Block[]){
  const ids=[...sourceIds];
  const byId=new Map(blocks.map(b=>[b.id,b]));
  const seen=new Set<string>(),roots:Block[]=[];
  for(const id of ids){
    if(seen.has(id))continue;
    seen.add(id);
    const b=byId.get(id);
    if(!b)continue;
    if(isAnswer(b)&&b.generation.sources.length){
      ids.push(...b.generation.sources.map(s=>s.id));
    }else roots.push(b);
  }
  return roots;
}

export function placeReading(reply:TextBlockData){
  const st=useCanvasStore.getState();
  const sources=reply.generation!.sources;
  const roots=readingRoots(sources.map(s=>s.id),[...st.sidebarAnswers,...st.blocks]);
  const key=JSON.stringify((roots.length?roots:sources.length?sources:[reply]).map(b=>b.id).sort());
  const book=roots.find(b=>b.kind==='book');
  const label=book?.fileName??sources[0]?.label??reply.generation!.prompt;
  const old=st.groups.find(g=>g.reading?.key===key&&g.blockIds.some(id=>st.getBlock(id)?.kind==='text'));
  const source=book??roots.find(b=>st.getBlock(b.id));
  const origin=source?getBlockWorldRect(source):{...reply.pos,w:0,h:0};

  const w=350, gap=22, top=44;
  const lines=docText(reply.doc).split('\n').reduce((n,p)=>n+Math.max(1,Math.ceil(p.length/17)),0);
  const height=Math.max(154,Math.min(360,Math.max(180,window.innerHeight*.38),lines*31)+76);
  let group:CanvasGroup;
  if(old){
    const members=st.blocks.filter(b=>old.blockIds.includes(b.id)).map(getBlockWorldRect);
    const y=Math.max(old.y+top,...members.map(b=>b.y+b.h+gap));
    reply.pos={x:old.x+gap,y};
    group={...old,blockIds:[...old.blockIds,reply.id],h:Math.max(old.h,y+height+gap-old.y),w:Math.max(old.w,w+2*gap)};
  }else{
    const boxes=[...st.blocks.map(getBlockWorldRect),...st.groups];
    const x=origin.x+origin.w+64;
    let y=origin.y;
    const h=top+height+gap;
    for(const b of boxes.sort((a,b)=>a.y-b.y)){
      if(x<b.x+b.w+gap && x+w+gap*3>b.x && y<b.y+b.h+gap && y+h+gap>b.y)y=b.y+b.h+gap;
    }
    group={id:newId(),reading:{key,title:'共读 · '+label},x,y,w:w+2*gap,h,blockIds:[reply.id],edgeIds:[],iconIds:[]};
    reply.pos={x:x+gap,y:y+top};
  }
  reply.size={w,h:'auto'};
  useCanvasStore.setState(s=>({
    blocks:[...s.blocks,reply],sidebarAnswers:[...s.sidebarAnswers,reply],
    layers:{...s.layers,ai:true,mine:true},
    groups:old?s.groups.map(g=>g.id===old.id?group:g):[...s.groups,group],dirty:true
  }));
  const from=sources.find(m=>st.getBlock(m.id))?.id??(source&&st.getBlock(source.id)?.id);
  if(from)st.addEdge({kind:'ai',from:{target:{type:'block',blockId:from,side:'auto'}},
    to:{target:{type:'block',blockId:reply.id,side:'auto'}},directed:false});
}

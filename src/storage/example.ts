import { emptyCanvasFile } from './schema';
import { createCanvas, openCanvas, useLibrary } from './useAutosave';
import { newId } from '../utils/id';
import type { TextBlockData } from '../store/types';

export const sampleKey = 'yidu.example.xiangtu';

function example() {
  const canvas = emptyCanvasFile('乡土中国');
  const zoom = Math.max(.3, Math.min(1.1, (innerWidth - 64) / 1090, (innerHeight - 230) / 500));
  canvas.viewport = { zoom, x: (innerWidth - 1090 * zoom) / 2, y: Math.max(76, (innerHeight - 500 * zoom) / 2 - 36) };
  function card(x:number, y:number, width:number, title:string, lines:string[], style:TextBlockData['style']) {
    const id = newId();
    canvas.blocks.push({
      kind:'text', id, pos:{ x,y }, size:{ w:width, h:'auto' }, style,
      doc:{ type:'doc', content:[
        { type:'heading', attrs:{level:2}, content:[{type:'text',text:title}] },
        ...lines.map(line=>({type:'paragraph', content:line.split('*').map((text,i)=>({
          type:'text',text, ...(i%2 ? {marks:[{type:'highlight',attrs:{color:'#efd399'}}]} : {}),
        })).filter(part=>part.text)})),
      ] },
    });
    return id;
  }
  const main = card(0, 40, 510, '《乡土中国》', [
    '费孝通　·　差序格局',
    '办婚宴该请谁？姑妈要请，常来照看祖母的邻居也要请。同一条巷子里的其他人呢？',
    '换成邻居办喜事，同一条巷子，便有了另一张名单。',
    '*关系的远近，要看从谁出发。*'
  ], {font:'song',fontSize:20});
  const concept = card(674, 0, 410, '差序格局', [
    '以自己为中心，关系一层层向外推开。亲疏远近不同，彼此承担的义务也跟着变。'
  ], {font:'song',fontSize:19,fill:'#fffdf5'});
  const question = card(674, 244, 410, '换个场景', [
    '如果巷子里要凑钱修一口井，出钱的人和婚宴上的客人，会是同一批吗？',
    '再读　→　《系维着私人的道德》'
  ], {font:'wenkai',fontSize:20,fill:'#faf9f4'});
  for (const [i,id] of [concept,question].entries()) {
    canvas.edges.push({id:newId(),kind:'annot',directed:true,annotationIds:[],
      from:{target:{type:'block',blockId:main,side:'right'}},
      to:{target:{type:'block',blockId:id,side:'left'}},
      style:{shape:'curve',width:1.6,sketchSeed:51+i,curvature:i ? .19 : -.19,color:'#bb7724'}});
  }
  return {canvas,assets:new Map<string,Blob>()};
}

export async function openExample() {
  const previous = localStorage.getItem(sampleKey);
  const library = useLibrary.getState();
  if (previous && library.entries.some(item=>item.id===previous&&!item.trashed)) {
    if (previous!==library.active) await openCanvas(previous);
    return;
  }
  await createCanvas(example());
  const active=useLibrary.getState().active;
  if (active!==library.active) {
    localStorage.setItem(sampleKey,active);
    useLibrary.setState({sampleId:active});
  }
}

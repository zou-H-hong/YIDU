import type { Block, Bounds, CanvasGroup, Edge, EdgeEndpoint, GroupMembers, LogicIcon, Vec2 } from './types';

// 端点用统一的对象 ID，群组只在计算连线时提供矩形，不创建额外的内容块。
export function groupNode(g:CanvasGroup) {
  return {kind:'group' as const,id:g.id,pos:{x:g.x,y:g.y},size:{w:g.w,h:g.h}};
}
export type PortNode = Block | ReturnType<typeof groupNode>;
export function portNodes(blocks:Block[], groups:CanvasGroup[]):PortNode[] {
  return groups.length ? [...blocks,...groups.map(groupNode)] : blocks;
}

export function sidePoint(r:Bounds, side:'top'|'bottom'|'left'|'right'):Vec2 {
  switch(side){
    case 'top': return {x:r.x+r.w/2,y:r.y};
    case 'bottom': return {x:r.x+r.w/2,y:r.y+r.h};
    case 'left': return {x:r.x,y:r.y+r.h/2};
    case 'right': return {x:r.x+r.w,y:r.y+r.h/2};
  }
}

export function facingSide(from:Vec2,to:Vec2) {
  const dx=to.x-from.x,dy=to.y-from.y;
  return Math.abs(dx)>=Math.abs(dy) ? dx>=0?'right':'left' : dy>=0?'bottom':'top';
}

// 解组、重新编组或最后一个成员移出时，外连线留在原端口，不改绑到某个成员。
export function groupChanges(previous:{groups:CanvasGroup[];blocks:Block[]},groups:CanvasGroup[],edges:Edge[]){
  const kept=new Set(groups.map(g=>g.id));
  const gone=new Map(previous.groups.filter(g=>!kept.has(g.id)).map(g=>[g.id,g]));
  if(!gone.size)return {groups,edges};
  const nodes=new Map(portNodes(previous.blocks,previous.groups).map(n=>[n.id,n]));
  const detach=(end:EdgeEndpoint,other:EdgeEndpoint,automatic:boolean):EdgeEndpoint=>{
    const t=end.target;
    if(t.type!=='block')return end;
    const g=gone.get(t.blockId);
    if(!g)return end;
    let side=t.side;
    if(automatic || !side || side==='auto'){
      const ot=other.target;
      const node=ot.type==='point'?undefined:nodes.get(ot.blockId);
      const center=ot.type==='point'?ot.pos:node && {
        x:node.pos.x+node.size.w/2,y:node.pos.y+(node.size.h==='auto'?120:node.size.h)/2,
      };
      side=center ? facingSide({x:g.x+g.w/2,y:g.y+g.h/2},center) : 'right';
    }
    const pos=sidePoint(g,side);
    return {...end,target:{type:'point',pos}};
  };
  return {groups,edges:edges.map(e=>{
    const from=detach(e.from,e.to,e.kind==='ai'),to=detach(e.to,e.from,e.kind==='ai');
    return from===e.from && to===e.to ? e : {...e,from,to};
  })};
}

export function memberCount(m: Partial<GroupMembers>) {
  return (m.blockIds?.length ?? 0) + (m.iconIds?.length ?? 0) + (m.edgeIds?.length ?? 0);
}

export function internalLine(edge: Edge, ids: Set<string>) {
  return edge.kind === 'annot' && [edge.from.target, edge.to.target].every(t =>
    t.type === 'point' || ids.has(t.blockId));
}

// 同一对象只属于一个组。删除、重新编组、移出时同时清理失效引用。
export function cleanGroups(groups: CanvasGroup[], blocks: Block[], edges: Edge[], icons: LogicIcon[]) {
  const availableBlocks = new Set(blocks.map(b => b.id));
  const availableIcons = new Set(icons.filter(i => i.attach.type === 'free').map(i => i.id));
  const availableEdges = new Map(edges.map(e => [e.id, e]));
  return groups.map(g => {
    const blockIds = g.blockIds.filter(id => availableBlocks.delete(id));
    const members = new Set(blockIds);
    const iconIds = g.iconIds.filter(id => availableIcons.delete(id));
    const edgeIds = g.edgeIds.filter(id => {
      const e = availableEdges.get(id);
      return e && internalLine(e, members) && availableEdges.delete(id);
    });
    return { ...g, blockIds, iconIds, edgeIds };
  }).filter(memberCount);
}

export function translateEdge(edge: Edge, delta: Vec2): Edge {
  const shift = (p: Vec2) => ({ x: p.x + delta.x, y: p.y + delta.y });
  const endpoint = (end: EdgeEndpoint): EdgeEndpoint => end.target.type === 'point'
    ? { ...end, target: { type: 'point', pos: shift(end.target.pos) } } : end;
  // 块与文字锚点本身已经随块位移，仅平移自由坐标。
  return { ...edge, from: endpoint(edge.from), to: endpoint(edge.to), points: edge.points?.map(shift) };
}

export function containsCenter(g: Bounds, box: Bounds) {
  const x = box.x + box.w / 2, y = box.y + box.h / 2;
  return x >= g.x && y >= g.y && x <= g.x + g.w && y <= g.y + g.h;
}

export function encompass(boxes: Bounds[], padding: number): Bounds {
  const x = Math.min(...boxes.map(b => b.x)) - padding;
  const y = Math.min(...boxes.map(b => b.y)) - padding;
  const w = Math.max(...boxes.map(b => b.x + b.w)) + padding - x;
  const h = Math.max(...boxes.map(b => b.y + b.h)) + padding - y;
  return { x, y, w, h };
}

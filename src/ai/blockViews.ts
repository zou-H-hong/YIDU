import type {Bounds,Vec2,AnchorTarget} from '../store/types';
import {useCanvasStore} from '../store/canvasStore';
import {measureMembers} from '../canvas/groupBounds';
import {drawSelection,drawingRefs} from './visualContext';
import type {Material} from './branch';

export type BlockView={items:Material[];box:Bounds;number:number;boxes:Map<string,Bounds>};

function touches(p:Vec2,r:Bounds,pad:number){
  return p.x>=r.x-pad&&p.x<=r.x+r.w+pad&&p.y>=r.y-pad&&p.y<=r.y+r.h+pad;
}

// 只画当前块和指向它的笔迹，避免同时画出重叠的其他文稿。
export function blockViews(){
  const st=useCanvasStore.getState();
  const boxes=measureMembers(),drawings=drawingRefs(st.blocks,st.edges,st.icons);
  const marks=st.icons.filter(i=>drawings.has(i.id)&&boxes.has(i.id));
  const edges=st.edges.filter(e=>e.kind==='annot'&&boxes.has(e.id));
  return {boxes,frame(item:Material,number:number):BlockView|undefined{
    const box=boxes.get(item.id);
    if(!box||item.excerpt)return;
    const items=[item];
    const hit=(target:AnchorTarget)=>target.type==='point'?touches(target.pos,box,20):target.blockId===item.id;
    for(const e of edges){
      if(hit(e.from.target)||hit(e.to.target))items.push(drawings.get(e.id)!);
    }
    for(const i of marks){
      const r=boxes.get(i.id)!;
      if(r.x>=box.x+box.w||r.y>=box.y+box.h||r.x+r.w<=box.x||r.y+r.h<=box.y)continue;
      items.push(drawings.get(i.id)!);
    }
    const pad=20;
    return {items,boxes,number,box:{x:box.x-pad,y:box.y-pad,w:box.w+pad*2,h:box.h+pad*2}};
  }};
}

export function renderView(view:BlockView,limit=540){
  return drawSelection(view.items,view.box,view.boxes,limit);
}

function encodeSheet(canvas:HTMLCanvasElement){
  return new Promise<string>((resolve,reject)=>canvas.toBlob(blob=>{
    if(!blob){reject(Error('无法生成局部图。'));return}
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result as string);
    reader.onerror=()=>reject(Error('无法读取局部图。'));
    reader.readAsDataURL(blob);
  },'image/jpeg',.88));
}

// 附图按材料顺序编号，距离不影响分辨率。每张最多两列三行。
export const perSheet=6;
export async function viewSheets(views:BlockView[],signal:AbortSignal){
  const images:string[]=[];
  for(let i=0;i<views.length;i+=perSheet){
    const group=views.slice(i,i+perSheet);
    const sheet=document.createElement('canvas');
    const cols=Math.min(2,group.length),width=600;
    const heights=group.map(v=>Math.min(540,Math.ceil(v.box.h*Math.min(2,560/v.box.w)))+44);
    const rows:number[]=[];
    for(let j=0;j<heights.length;j+=cols)rows.push(Math.max(...heights.slice(j,j+cols)));
    sheet.width=cols*width;
    sheet.height=rows.reduce((a,b)=>a+b,0);
    const ctx=sheet.getContext('2d')!;
    ctx.fillStyle='#fff';ctx.fillRect(0,0,sheet.width,sheet.height);
    ctx.fillStyle='#333';ctx.font='bold 21px sans-serif';
    for(const [j,view] of group.entries()){
      signal.throwIfAborted();
      const row=Math.floor(j/cols),x=j%cols*width,y=rows.slice(0,row).reduce((a,b)=>a+b,0);
      const frame=await renderView(view,560);
      const k=Math.min(1,(rows[row]-44)/frame.height);
      ctx.fillText('#'+view.number,x+18,y+27);
      ctx.drawImage(frame,x+(width-frame.width*k)/2,y+34,frame.width*k,frame.height*k);
      // 一批材料逐块交出主线程，允许用户停止。
      if(j<group.length-1)await new Promise(r=>setTimeout(r,0));
    }
    images.push(await encodeSheet(sheet));
  }
  return images;
}

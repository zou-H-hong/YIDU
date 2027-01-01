import {signGeometry} from '../canvas/signGeometry';
import {glyphOf,signOf} from '../canvas/logicIconDefs';
import {useCanvasStore} from '../store/canvasStore';
import {portNodes,encompass} from '../store/groups';
import {screenToWorld} from '../canvas/coords';
import {measureMembers} from '../canvas/groupBounds';
import {routeEdge} from '../edges/edgeGeometry';
import {assetStore} from '../assets/assetStore';
import type {Material} from './branch';
import type {Block,Bounds,Edge,LogicIcon,Vec2,Viewport} from '../store/types';

export function drawingRefs(blocks:Block[],edges:Edge[],icons:LogicIcon[]){
  const refs=new Map<string,Material>();
  const add=(id:string,label:string)=>refs.set(id,{id,label,body:label,visual:true,limited:false});
  for(const b of blocks)if(b.kind==='image')add(b.id,b.alt||'图片');
  for(const i of icons)if(i.mark)add(i.id,i.mark.shape==='ellipse'?'手绘圈':'手绘框');else if(!i.bookmark&&i.attach.type==='free')add(i.id,signOf(i.sign)?.label??'逻辑符号 '+glyphOf(i));
  for(const e of edges)if(e.kind==='annot')add(e.id,'手绘线'+(e.label?.text?' · '+e.label.text:''));
  return refs;
}

// 按屏幕中的实际行位置绘制选中文字，让小圈和下划线也能指向段落中的具体词。
function paintText(ctx:CanvasRenderingContext2D,id:string,vp:Viewport){
  const root=document.querySelector<HTMLElement>('[data-block-id="'+CSS.escape(id)+'"] .text-content, [data-block-id="'+CSS.escape(id)+'"] .quote-card');
  if(!root)return false;
  const boundary=root.getBoundingClientRect();
  const start=screenToWorld(boundary,vp);
  ctx.save();
  ctx.beginPath();ctx.rect(start.x,start.y,boundary.width/vp.zoom,boundary.height/vp.zoom);ctx.clip();
  let count=0;
  for(const paragraph of root.querySelectorAll('.ProseMirror,.quote-text,.quote-note')){
    const nodes=document.createTreeWalker(paragraph,NodeFilter.SHOW_TEXT);
    const range=document.createRange();
    let node=nodes.nextNode();
    while(node&&count<1800){
      const text=node.textContent??'';
      range.selectNodeContents(node);
      const rect=range.getBoundingClientRect();
      if(rect.top>boundary.bottom)break;
      if(rect.bottom>boundary.top){
        const mark=node.parentElement?.closest<HTMLElement>('mark');
        const dec=node.parentElement?.closest<HTMLElement>('[data-decoration],u');
        if(mark||dec){
          ctx.save();
          for(const r of range.getClientRects()){
            const {x,y}=screenToWorld(r,vp),w=r.width/vp.zoom,h=r.height/vp.zoom;
            if(mark){
              ctx.fillStyle=mark.dataset.color||mark.style.backgroundColor||'#ffe29b';
              ctx.fillRect(x,y+h*.54,w,h*.46);
            }
            if(dec){
              ctx.strokeStyle=dec.dataset.decorationColor||'#ad5538';
              ctx.lineWidth=Number(dec.dataset.decorationThickness)||1.6;
              ctx.beginPath();
              const kind=dec.dataset.decorationKind;
              if(kind==='circle')ctx.ellipse(x+w/2,y+h/2,w/2+2,h/2+1,0,0,2*Math.PI);
              else{
                const line=y+(kind==='overline'?0:kind==='strike'?h*.5:h);
                ctx.moveTo(x,line);ctx.lineTo(x+w,line);
              }
              ctx.stroke();
            }
          }
          ctx.restore();
        }
        for(let i=0;i<text.length&&count<1800;){
          const char=String.fromCodePoint(text.codePointAt(i)!);
          range.setStart(node,i);i+=char.length;range.setEnd(node,i);
          const r=range.getBoundingClientRect();
          if(r.top>boundary.bottom)break;
          if(r.bottom<boundary.top||!r.width)continue;
          const pt=screenToWorld(r,vp);
          ctx.font=Math.max(8,r.height/vp.zoom*.81)+'px sans-serif';
          ctx.fillText(char,pt.x,pt.y+r.height/vp.zoom/2,r.width/vp.zoom);
          count++;
        }
      }
      node=nodes.nextNode();
    }
  }
  ctx.restore();
  return count>0;
}

export async function visualContext(items:Material[]){
  return (await drawSelection(items)).toDataURL('image/png');
}

// 一次量测可供多张局部图复用。缩略图直接显示在本地 canvas，不编码为请求图片。
export async function drawSelection(items:Material[],crop?:Bounds,boxes=measureMembers(),limit=1400){
  const st=useCanvasStore.getState();
  items=items.filter(m=>!m.excerpt);
  const ids=new Set(items.map(i=>i.id));
  const selected=items.filter(i=>{
    const b=boxes.get(i.id);
    return b&&(!crop||b.x<crop.x+crop.w&&b.x+b.w>crop.x&&b.y<crop.y+crop.h&&b.y+b.h>crop.y);
  });
  if(items.some(i=>i.visual&&!boxes.has(i.id)))throw Error('部分图形已隐藏或移除，请重新选择。');
  const area=crop??encompass(selected.map(i=>boxes.get(i.id)!),32);
  const scale=Math.min(2,limit/Math.max(area.w,area.h));
  const canvas=document.createElement('canvas');
  canvas.width=Math.ceil(area.w*scale);canvas.height=Math.ceil(area.h*scale);
  const ctx=canvas.getContext('2d');
  if(!ctx)throw Error('无法读取画布图形。');
  ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.scale(scale,scale);ctx.translate(-area.x,-area.y);
  ctx.lineJoin='round';ctx.lineCap='round';
  const font=Math.max(15,13/scale);
  ctx.font='500 '+font+'px sans-serif';
  ctx.textBaseline='middle';
  for(const item of selected){
    const block=st.getBlock(item.id);
    if(!block)continue;
    const {x,y,w,h}=boxes.get(item.id)!;
    if(block.kind==='image'){
      const blob=assetStore.get(block.assetRef.path);
      if(!blob)throw Error('找不到选中的图片。');
      try{
        const image=await createImageBitmap(blob);
        ctx.drawImage(image,x,y,w,h);image.close();
      }catch{throw Error('无法读取这张图片，请换成 PNG 或 JPEG 再选。')}
    }else{
      ctx.fillStyle=block.style?.fill||'#faf9f5';ctx.strokeStyle='#bfc1b9';ctx.lineWidth=1.5;
      ctx.fillRect(x,y,w,h);ctx.strokeRect(x,y,w,h);
      ctx.fillStyle='#142534';
      if((block.kind==='text'||block.kind==='quote')&&paintText(ctx,block.id,st.viewport))continue;
      const title=item.label.replace(/\s+/g,' ').slice(0,32);
      ctx.fillText(title,x+8,y+h/2,Math.max(1,w-16));
    }
  }
  const style=(s:{width:number;color:string;dashed?:boolean})=>{
    ctx.strokeStyle=s.color;ctx.fillStyle=s.color;ctx.lineWidth=Math.max(s.width,2/scale);
    ctx.setLineDash(s.dashed?[8/scale,5/scale]:[]);
  };
  for(const icon of st.icons){
    const mark=icon.mark;
    if(!ids.has(icon.id)||icon.attach.type!=='free'||icon.bookmark)continue;
    if(!mark){
      const size=icon.symbolSize??34,pos=icon.attach.pos;
      ctx.save();ctx.fillStyle='#2b3133';ctx.textAlign='center';ctx.textBaseline='middle';
      const sign=signOf(icon.sign);
      if(sign){
        const height=icon.symbolHeight??size;
        const shape=signGeometry(sign,size,height,icon.rotation);
        ctx.translate(pos.x+size/2,pos.y+height/2);ctx.rotate((icon.rotation??0)*Math.PI/180);
        if(shape.flip)ctx.scale(-1,1);
        ctx.translate(-shape.w/2,-shape.h/2);
        ctx.lineWidth=shape.stroke;ctx.strokeStyle=ctx.fillStyle;
        const path=new Path2D(shape.path);
        if(shape.solid)ctx.fill(path);else ctx.stroke(path);
      }else{
        ctx.font=size*.8+'px "Segoe UI Symbol",sans-serif';ctx.fillText(glyphOf(icon),pos.x+size/2,pos.y+size/2);
      }
      ctx.restore();
      continue;
    }
    const {x,y}=icon.attach.pos,{w,h}=mark;
    style(mark.style);ctx.beginPath();
    if(mark.shape==='ellipse')ctx.ellipse(x+w/2,y+h/2,w/2,h/2,0,0,2*Math.PI);
    else ctx.rect(x,y,w,h);
    ctx.stroke();
  }
  const nodes=portNodes(st.blocks,st.groups);
  for(const edge of st.edges){
    if(!ids.has(edge.id)||edge.kind!=='annot')continue;
    const curve=routeEdge(edge.from.target,edge.to.target,nodes,edge)?.curve;
    if(!curve)throw Error('无法定位所选线条，请检查端点。');
    style(edge.style);ctx.stroke(new Path2D(curve.path));ctx.setLineDash([]);
    const cap=(p:Vec2,a:number,kind?:string)=>{
      if(!kind||kind==='none')return;
      ctx.save();ctx.translate(p.x,p.y);ctx.rotate(a);ctx.beginPath();
      const r=Math.max(9,10/scale);
      if(kind==='bar'){ctx.moveTo(0,-r/2);ctx.lineTo(0,r/2)}
      else if(kind==='dot'||kind==='ring')ctx.arc(0,0,r/3,0,2*Math.PI);
      else{ctx.moveTo(-r,-r*.55);ctx.lineTo(0,0);ctx.lineTo(-r,r*.55)}
      if(kind==='dot'||kind==='triangle')ctx.fill();
      ctx.stroke();ctx.restore();
    };
    cap(curve.start,curve.startAngle,edge.style.startCap);
    cap(curve.end,curve.endAngle,edge.style.endCap??(edge.directed?'arrow':'none'));
    if(edge.label?.text)ctx.fillText(edge.label.text,curve.mid.x,curve.mid.y-font,240);
  }
  return canvas;
}

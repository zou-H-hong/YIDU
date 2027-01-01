import type {GuideSign} from './logicIconDefs';

// 按画布尺寸重排路径，笔宽、箭头和弯折半径独立于选择框的长宽比。
export function signGeometry(sign:GuideSign,width:number,height:number,rotation=0){
  const sideways=rotation%180!==0;
  const w=sideways?height:width,h=sideways?width:height;
  const x=w/2,y=h/2;
  const l=3,r=w-3,t=3,b=h-3;
  const u=r-l,v=b-t;
  const wing=Math.min(11,5+u*.05,u*.23,v*.22);
  const depth=wing*.63;
  const top=t+wing, bottom=b-wing;
  const head=(tip:number,cy:number,dir=1)=>
    `M${tip-dir*depth} ${cy-wing}L${tip} ${cy}L${tip-dir*depth} ${cy+wing}`;
  // 两段相切圆角间允许插入一段竖线。高而窄时中间延长，横向拉伸时曲线逐渐舒展。
  const bend=(x1:number,y1:number,x2:number,y2:number)=>{
    const dx=x2-x1,dy=y2-y1;
    const mid=x1+dx/2,ry=Math.sign(dy)*Math.min(Math.abs(dy)/2,Math.abs(dx)*.82);
    // 横向较宽时中点仍有斜率，窄高时逐渐变为垂直切线。
    const vertical=Math.min(1,Math.abs(dy/dx)/1.64);
    const k=.52+.16*vertical;
    const lean=dx*.15*(1-vertical);
    return `M${x1} ${y1} C${x1+dx*k/2} ${y1} ${mid-lean} ${y1+ry*(1-k)} ${mid} ${y1+ry}
      V${y2-ry} C${mid+lean} ${y2-ry*(1-k)} ${x2-dx*k/2} ${y2} ${x2} ${y2}`;
  };
  let path='';
  switch(sign.id){
    case 'split':
    case 'merge':{
      const split=sign.id==='split';
      const start=split?l:r,end=split?r:l,dir=split?1:-1;
      const fork=start+dir*u*.26;
      const exit=end-dir*Math.max(depth+1,u*.18);
      path=`M${start} ${y}H${fork}`;
      for(const cy of [top,bottom]){
        path+=bend(fork,y,exit,cy)+`H${end}`;
        if(split)path+=head(end,cy);
      }
      if(!split)path+=head(start,y);
      break;
    }
    case 'step':{
      const d=Math.min(u*.32,v*.34);
      path=`M${l} ${t}H${r-d}L${r} ${y}L${r-d} ${b}H${l}L${l+d} ${y}Z`;
      break;
    }
    case 'terminal':{
      const radius=Math.min(u,v)/2;
      path=`M${l+radius} ${t}H${r-radius}a${radius} ${radius} 0 0 1 ${radius} ${radius}
        V${b-radius}a${radius} ${radius} 0 0 1 ${-radius} ${radius}
        H${l+radius}a${radius} ${radius} 0 0 1 ${-radius} ${-radius}
        V${t+radius}a${radius} ${radius} 0 0 1 ${radius} ${-radius}Z`;
      break;
    }
    case 'decision':path=`M${x} ${t}L${r} ${y}L${x} ${b}L${l} ${y}Z`;break;
    case 'overlap':{
      const rx=u*.32,ry=v/2;
      for(const cx of [l+rx,r-rx])path+=`M${cx-rx} ${y}a${rx} ${ry} 0 1 1 ${2*rx} 0a${rx} ${ry} 0 1 1 ${-2*rx} 0Z`;
      break;
    }
    case 'exchange':
      path=`M${l} ${top}H${r}l${-wing} ${-wing}M${r} ${bottom}H${l}l${wing} ${wing}`;
      break;
    case 'cycle':{
      const radius=Math.min(u*.44,v*.34,30);
      const gap=Math.min(v*.12,5);
      path=`M${l} ${y-gap}V${t+radius}Q${l} ${t} ${l+radius} ${t}H${r-radius}Q${r} ${t} ${r} ${t+radius}V${y-gap}
        l${-wing*.8} ${-wing*.8} M${r} ${y+gap}V${b-radius}Q${r} ${b} ${r-radius} ${b}H${l+radius}Q${l} ${b} ${l} ${b-radius}V${y+gap}l${wing*.8} ${wing*.8}`;
      break;
    }
    case 'forward':
    case 'both':{
      const both=sign.id==='both';
      const a=Math.min(14,v/2,u*(both ? .30:.52)),d=Math.min(a*1.08,u*(both ? .31:.56));
      const shaft=Math.min(4,a*.45);
      path=`M${both?l+d:l} ${y-shaft}H${r-d}V${y-a}L${r} ${y}L${r-d} ${y+a}V${y+shaft}H${both?l+d:l}`;
      path+=both?`V${y+a}L${l} ${y}L${l+d} ${y-a}Z`:'Z';
      break;
    }
    case 'turn':
    case 'back':{
      const a=Math.min(11,u*.32,v*.36),cy=t+a;
      const left=l+3,rad=Math.min(u*.42,v*.4,26);
      path=`M${l} ${b}V${cy+rad}Q${l} ${cy-3} ${left+rad} ${cy-3}H${r-a}
        V${t}L${r} ${cy}L${r-a} ${cy+a}V${cy+3}H${left+rad}
        Q${l+6} ${cy+3} ${l+6} ${cy+rad}V${b}Z`;
      break;
    }
  }
  return {path,solid:'solid' in sign,stroke:2.5,w,h,flip:sign.id==='back'};
}

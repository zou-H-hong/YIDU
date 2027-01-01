import {createContext} from 'react';

// 以最初的暖灰画布和文字纸面为基准，四种纸面各提升约 8 级明度。
export const papers={
  classic:{name:'砚灰',canvas:'#f2f1f0',card:'#faf9f8'},
  paper:{name:'纸页',canvas:'#f7f4ed',card:'#fffdf5'},
  parallel:{name:'竹青',canvas:'#eef1ee',card:'#f6f9f6'},
  dark:{name:'夜读',canvas:'#222927',card:'#2a312f'},
} as const;
export type Mode=keyof typeof papers;
export const PaperMode=createContext<Mode>('parallel');

// 取宋瓷、绢本和矿物颜料的配色意向，末两位为不透明度。
export const tints=[
  ['天青','#76adb365'],['影青','#92c6bb60'],['粉青','#79a68d60'],['竹月','#acc59072'],
  ['月白','#acc9e474'],['青黛','#727fa455'],['藕荷','#ac92b863'],['丁香','#c7a8c870'],
  ['杏子','#e6ae6c5c'],['缃叶','#dcc17369'],['赭石','#c68e6760'],['胭脂','#cf827d5c'],
  ['绢白','#ffeece8c'],['茶褐','#a7846755'],['烟墨','#76808040'],['原灰','#faf9f8'],
] as const;

export const hex=(n:number)=>Math.round(n).toString(16).padStart(2,'0');
export function rgba(value:string){
  const v=value==='transparent'?'00000000':value.slice(1);
  const full=v.length<=4?[...v].map(c=>c+c).join(''):v;
  return [0,2,4,6].map(i=>parseInt(full.slice(i,i+2)||'ff',16));
}
const rgb=(channels:number[])=>'#'+channels.slice(0,3).map(hex).join('');
const mix=(base:number[],top:number[],alpha:number)=>base.slice(0,3).map((c,i)=>c+(top[i]-c)*alpha);

export function cardPaint(mode:Mode,value?:string,ai=false){
  const {canvas,card}=papers[mode];
  const defaultFill=ai?rgb(mix(rgba(card),rgba(mode==='dark'?'#83bbab':'#437870'),.05)):card;
  const fill=value||defaultFill;
  const valid=fill==='transparent'||/^#(?:[a-f\d]{3,4}|[a-f\d]{6}|[a-f\d]{8})$/i.test(fill);
  // 旧文件中的其他 CSS 颜色仍按原值显示。
  const pigment=rgba(valid?fill:defaultFill);
  const visible=mix(rgba(canvas),pigment,pigment[3]/255);
  const brightness=visible.reduce((total,c,i)=>{
    const x=c/255;
    return total+[.2126,.7152,.0722][i]*(x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
  },0);
  const dim=brightness<.2;
  const edge=visible.map(c=>c*(dim?.63:.83));
  return {fill,stroke:rgb(edge),dim,solid:rgb(visible)};
}

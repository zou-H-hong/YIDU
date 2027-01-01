import {extractChapters} from './nav';
import type {Heading,Part,Passage,Search} from './libraryIndex';

// 每个片段只存一张相邻字符位图。可能有散列碰撞，命中后必须用原文复核。
type Piece={chapter:number;start:number;end:number;part:Part;bits:Uint32Array};
const pieces:Piece[]=[],outline:Heading[]=[];
function hash(a:number,b:number){return ((a*2654435761 ^ b*1597334677)>>>20)}
function add(part:Part){
  const {text,section}=part;
  const headings=part.headings??extractChapters(text,Infinity);
  if(!headings.length||headings[0].offset>0)headings.unshift({offset:0,title:part.title||'正文',depth:0});
  for(let i=0;i<headings.length;i++){
    const h=headings[i],end=headings[i+1]?.offset??text.length;
    const chapter=outline.length;
    outline.push({...h,section,chapter});
    for(let start=h.offset;start<end;start+=1080){
      const stop=Math.min(end,start+1200);
      const bits=new Uint32Array(128);
      const chunk=text.slice(start,stop).toLowerCase();
      for(let j=1;j<chunk.length;j++){
        const n=hash(chunk.charCodeAt(j-1),chunk.charCodeAt(j));
        bits[n>>>5]|=1<<(n&31);
      }
      pieces.push({chapter,start,end:stop,part,bits});
      if(stop===end)break;
    }
  }
}
function keywords(input:string){
  const words=new Set<string>();
  const groups=input.toLowerCase().replace(/请问|请你|如何|为什么|这个|什么|作者|这本书|文中|关于|哪些|解释|分析|一下|总结|介绍|怎么|[的是与和了在有对吗呢]/g,' ')
    .match(/[一-鿿]+|[a-z0-9_-]+/g)??[];
  for(const w of groups){
    if(w.length>1)words.add(w.slice(0,48));
    if(/^[一-鿿]{3}/.test(w))for(let i=1;i<w.length && words.size<32;i++)words.add(w.slice(i-1,i+1));
    if(words.size>=32)break;
  }
  return [...words];
}
function search({query,terms=[],chapters=[],limit=6,exact=false}:Search):Passage[]{
  const phrase=query.trim().toLowerCase();
  const words=Array.from(new Set([phrase.slice(0,100),...terms.map(t=>t.trim().toLowerCase()),...(exact?[]:keywords(phrase.slice(0,400)))].filter(Boolean)));
  const grams=words.map(w=>w.length>1?hash(w.charCodeAt(0),w.charCodeAt(1)):-1);
  const frequency=words.map(()=>0);
  const matches:{piece:Piece;counts:number[];at:number}[]=[];
  for(const piece of pieces){
    const {bits,start,end,part}=piece;
    const preferred=chapters.includes(piece.chapter);
    const first=start===outline[piece.chapter].offset;
    if(!(preferred&&first)&&!grams.some(n=>n<0||bits[n>>>5]&(1<<(n&31))))continue;
    const chunk=part.text.slice(start,end).toLowerCase();
    let at=-1;
    const counts=words.map((w,i)=>{
      let p=chunk.indexOf(w),tf=0;
      if(p<0)return 0;
      if(at===-1)at=p;
      frequency[i]++;
      while(p>=0 && tf<8){tf++;p=chunk.indexOf(w,p+w.length)}
      return tf;
    });
    if(at>=0||preferred&&first)matches.push({piece,counts,at:Math.max(0,at)});
  }
  const idf=frequency.map(n=>Math.log(1+(pieces.length-n+.5)/(n+.5)));
  const ranked=matches.map(({piece,counts,at})=>{
    const h=outline[piece.chapter];
    let score=chapters.includes(piece.chapter)?6:0;
    for(let i=0;i<counts.length;i++){
      const n=counts[i];
      if(n)score+=idf[i]*n*2.2/(n+1.2*(.25+.75*(piece.end-piece.start)/1080))*(words[i].length>=3?2:1);
    }
    if(counts[0])score+=50;
    if(h.offset===piece.start&&words.some(w=>h.title.toLowerCase().includes(w)))score+=4;
    return {piece,at:piece.start+at,score};
  }).sort((a,b)=>b.score-a.score);
  // 概览问题分散取样，不把开头几段当作整本书。
  if(!exact&&(!ranked.length||/概述|概括|全书|总结|大意|主旨|综述/.test(query))){
    const samples=[];
    for(let i=0;i<Math.min(pieces.length,limit);i++){
      const piece=pieces[Math.round(i*(pieces.length-1)/Math.max(1,Math.min(pieces.length,limit)-1))];
      samples.push({piece,at:piece.start,score:0});
    }
    ranked.splice(ranked.length?1:0,0,...samples);
  }
  const out:Passage[]=[];
  for(const {piece,at,score} of ranked){
    const h=outline[piece.chapter];
    if(out.some(r=>r.section===h.section&&Math.abs(r.offset-at)<180))continue;
    const next=outline[h.chapter+1];
    const stop=next?.section===h.section?next.offset:piece.part.text.length;
    const lo=Math.max(h.offset,at-340),hi=Math.min(stop,lo+1080);
    const body=piece.part.text.slice(lo,hi);
    if(!body.trim())continue;
    const excerpt=piece.part.text.slice(Math.max(lo,at-32),Math.min(hi,at+92)).replace(/\s+/g,' ').trim();
    out.push({...h,offset:at,body,excerpt,score,needle:piece.part.text.slice(at,Math.min(hi,at+(exact?phrase.length:28))).trim()});
    if(out.length>=limit)break;
  }
  return out;
}
self.onmessage=async({data})=>{
  const {id,blob,parts,request}=data;
  try{
    if(request)self.postMessage({id,value:search(request)});
    else{
      if(blob)add({text:await blob.text(),section:0,title:'正文'});
      else for(const part of parts)add(part);
      self.postMessage({id,value:outline});
    }
  }catch{self.postMessage({id,error:'文档索引失败，请检查文件格式。'})}
};

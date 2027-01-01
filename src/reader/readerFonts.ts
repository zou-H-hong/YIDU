import {idbGet,idbSet,idbDel} from '../storage/idb';
import {nanoid} from 'nanoid';

export const categories=['全部','宋体','楷体','黑圆'] as const;
export const readerFonts=[
  {value:'song',label:'思源宋体',category:'宋体',stack:'Reader-song, "Songti SC", SimSun, serif'},
  {value:'hei',label:'思源黑体',category:'黑圆',stack:'Reader-hei, "Microsoft YaHei", sans-serif'},
  {value:'wenkai',label:'霞鹜文楷',category:'楷体',stack:'Reader-wenkai, serif'},
  {value:'jin',label:'寒蝉锦书宋',category:'宋体',stack:'Reader-jin, serif'},
  {value:'huo',label:'寒蝉活宋',category:'宋体',stack:'Reader-huo, serif'},
  {value:'kai',label:'寒蝉正楷',category:'楷体',stack:'Reader-kai, serif'},
  {value:'ma',label:'马善政楷书',category:'楷体',stack:'Reader-ma, serif'},
  {value:'duan',label:'寒蝉端黑宋',category:'黑圆',stack:'Reader-duan, sans-serif'},
  {value:'round',label:'寒蝉全圆',category:'黑圆',stack:'Reader-round, sans-serif'},
] as const;
export type BuiltinFont=typeof readerFonts[number];
type CustomFont={value:`user-${string}`;label:string;installed:boolean;bold?:boolean};
export type ReaderFont=typeof readerFonts[number]['value']|CustomFont['value'];
const key='text-canvas.reader.fonts';
const customKey=(id:string)=>'reader-font:'+id;
function readCustom():CustomFont[]{
  try{
    const list=JSON.parse(localStorage.getItem(key)??'[]');
    return list.filter((f:CustomFont)=>/^user-[\w-]+$/.test(f.value)&&typeof f.label==='string'&&f.label);
  }catch{return []}
}
export let userFonts=readCustom();
export const validFont=(id:string)=>[...readerFonts,...userFonts].some(f=>f.value===id);
export function fontStack(font:ReaderFont){
  const entry=userFonts.find(f=>f.value===font);
  if(entry)return (entry.installed?CSS.escape(entry.label):entry.value)+', "Songti SC", SimSun, serif';
  return readerFonts.find(f=>f.value===font)?.stack??readerFonts[0].stack;
}
export const weights=(font:ReaderFont)=>['song','hei'].includes(font)?[300,400,500,600,700]:
  font==='wenkai'?[300,400,500]:
  userFonts.find(f=>f.value===font)?.bold?[400,700]:[400];

function saveList(list:CustomFont[]){
  localStorage.setItem(key,JSON.stringify(list));
  userFonts=list;
}
export async function addFont(input:File|string,bold=false){
  const installed=typeof input==='string';
  const label=installed?input:input.name.replace(/\.[^.]+$/,'');
  if(!label||label.length>160)throw Error('请使用较短的字体名称');
  const found=userFonts.find(f=>f.label===label&&f.installed===installed);
  if(found)return found.value;
  const value=`user-${nanoid()}` as const;
  if(!installed){
    if(input.size>64*1024*1024)throw Error('请选择 64 MB 以内的字体文件');
    try{await new FontFace(value,await input.arrayBuffer()).load()}
    catch{throw Error('无法加载这个字体，请检查字体文件')}
    await idbSet(customKey(value),input);
  }
  try{saveList([...userFonts,{value,label,installed,bold}])}
  catch(e){if(!installed)await idbDel(customKey(value));throw e}
  return value;
}
export async function removeFont(font:CustomFont){
  if(!font.installed)await idbDel(customKey(font.value));
  saveList(userFonts.filter(f=>f.value!==font.value));
  for(const face of document.fonts)if(face.family===font.value)document.fonts.delete(face);
}

const variable=(font:string)=>font==='song'||font==='hei';
const pending=new WeakMap<Document,Set<string>>();
async function loadFile(doc:Document,font:ReaderFont){
  const loading=pending.get(doc)??new Set<string>();
  if(loading.has(font)||[...doc.fonts].some(f=>f.family===font))return;
  pending.set(doc,loading);loading.add(font);
  try{
    const file=await idbGet<Blob>(customKey(font));
    if(!file)return;
    const face=await new FontFace(font,await file.arrayBuffer()).load();
    if(userFonts.some(f=>f.value===font))doc.fonts.add(face);
  }finally{loading.delete(font)}
}
function face(file:string,family:string,weight:number|string){
  const url=new URL('/fonts/reader/'+file+'.woff2',location.href);
  return `@font-face{font-family:${family};src:url("${url}") format("woff2");font-weight:${weight};font-display:swap}`;
}

// 预览只含对应按钮的字形，避免打开字体选择器就下载整套正文。
export function installPreviews(){
  if(document.getElementById('reader-font-samples'))return;
  const style=document.createElement('style');
  style.id='reader-font-samples';
  style.textContent=readerFonts.map(({value})=>{
    return face(value+'-preview','Sample-'+value,400);
  }).join('\n');
  document.head.appendChild(style);
}
export function sampleStack(f: BuiltinFont){
  return 'Sample-'+f.value+', serif';
}

// 只装入当前字体的声明。EPUB 子文档的基址与应用不同，字体地址须指向本地应用。
export function installFont(doc:Document,font:ReaderFont){
  if(userFonts.some(f=>f.value===font&&!f.installed)){
    void loadFile(doc,font).catch(()=>{/* 无法加载本地副本时使用系统宋体 */});
    return;
  }
  if(!readerFonts.some(f=>f.value===font)||doc.getElementById('reader-font-'+font))return;
  const style=doc.createElement('style');
  style.id='reader-font-'+font;
  doc.head.appendChild(style);
  style.textContent=variable(font)?face(font,'Reader-'+font,'250 900'):
    weights(font).map(w=>face(font+(w===400?'':w),'Reader-'+font,w)).join('\n');
}

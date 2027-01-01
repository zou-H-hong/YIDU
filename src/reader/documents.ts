import type { BookBlockData } from '../store/types';

export const formatColors = {
  web:'#267892', epub: '#387961', pdf: '#ba503c', docx: '#3a67a6', txt: '#596571', md: '#7662a4',
};
// 保留旧画布未写入 accent 时使用的映射，新增文稿单独配色。
const accents = ['#287f80','#ae6247','#596bb1','#8a5794','#517b45','#ad7222','#9f506d','#397da5'];
const inks = [
  '#39847e','#b05f4c','#6775a5','#8b7d38','#935f89','#427fa2',
  '#66854f','#ae5371','#9d6b37','#8166a3','#41848e','#77804a',
];

// 转到 OKLab。按最小感知色差选色，避免连续几本书都落在相近的青绿色。
function lab(hex:string){
  const [r,g,b]=[1,3,5].map(i=>{
    const x=parseInt(hex.slice(i,i+2),16)/255;
    return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;
  });
  const l=Math.cbrt(.412221*r+.536333*g+.051446*b);
  const m=Math.cbrt(.211903*r+.680700*g+.107397*b);
  const s=Math.cbrt(.088302*r+.281719*g+.629979*b);
  return [.210454*l+.793618*m-.004072*s,1.977998*l-2.428592*m+.450594*s,.025904*l+.782772*m-.808676*s];
}
export function chooseAccent(used:string[]){
  const valid=used.filter(c=>/^#[0-9a-f]{6}$/i.test(c)).map(c=>c.toLowerCase());
  const counts=inks.map(c=>valid.filter(v=>v===c).length);
  const least=Math.min(...counts);
  // 用完整套后优先选使用次数最少且与最近几本文稿有区分的颜色。
  const others=(least?valid.slice(-5):Array.from(new Set(valid))).map(lab);
  let chosen=inks[0],best=-1;
  inks.forEach((ink,i)=>{
    if(counts[i]!==least)return;
    const [l,a,b]=lab(ink);
    const gap=others.reduce((d,[x,y,z])=>Math.min(d,Math.hypot(x-l,y-a,z-b)),Infinity);
    if(gap>best){best=gap;chosen=ink}
  });
  return chosen;
}

export function bookColor(book: Pick<BookBlockData,'id'|'accent'>) {
  const index = [...book.id].reduce((a,c) => a * 31 + c.charCodeAt(0) | 0, 0);
  return book.accent ?? accents[Math.abs(index) % accents.length];
}

export function shortTitle(fileName: string) {
  const name = fileName.replace(/\.[^.]+$/, '').trim() || fileName;
  return Array.from(name).slice(0, /[\u3400-\u9fff]/u.test(name) ? 5 : 9).join('');
}

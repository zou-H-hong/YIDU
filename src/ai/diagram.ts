const types=['chain','contrast','cycle','tree','confluence','narrow'] as const;
export type Diagram={kind:typeof types[number];labels:string[];caption:string};
const validText=(s:unknown):s is string=>typeof s==='string'&&!!s.trim()&&!/[<>\u0000-\u001f]/.test(s);

// 模型只交付概念关系，路径、字号和颜色由本地排版，绝不挂载返回的 HTML 或 SVG。
export function parseDiagram(answer:string):{body:string;diagram?:Diagram}{
  try{
    const data=JSON.parse(answer.slice(answer.indexOf('{'),answer.lastIndexOf('}')+1));
    if(types.includes(data.kind)&&Array.isArray(data.labels)&&data.labels.every(validText)&&
      data.labels.length>=2&&data.labels.length<=4&&data.labels.every((s:string)=>[...s].length<=14)&&
      validText(data.memory)&&typeof data.explanation==='string'&&data.explanation.trim()){
      const diagram:Diagram={kind:data.kind,labels:data.labels,caption:data.memory};
      return {body:data.explanation.trim()+'\n\n记忆线索 · '+diagram.caption,diagram};
    }
    if(typeof data.explanation==='string'&&data.explanation.trim())return {body:data.explanation};
  }catch{/* 纯文本回答也能正常阅读 */}
  // 少数模型用文字箭头直接给出关系。只取明确的顺序，保留原解释。
  for(const line of answer.split('\n')){
    const labels=line.split(/\s*(?:→|->|⇒)\s*/).map(s=>s.trim());
    if(labels.length>=2&&labels.length<=4&&labels.every(s=>validText(s)&&Array.from(s).length<=7))
      return {body:answer,diagram:{kind:'chain',labels,caption:line}};
  }
  return {body:answer};
}
const escapeXml=(s:string)=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

// 以轨迹和留白表达关系。标注避开主线，历史四种布局同样使用新画法。
export function diagramSvg(d:Diagram){
  if(!d||!types.includes(d.kind)||!Array.isArray(d.labels)||d.labels.length<2||d.labels.length>4||!d.labels.every(validText))return '';
  const chalk='#eeeadd',gold='#e6ce84',paper='#25332e';
  const art:string[]=[];
  function line(path:string,width=3,color=chalk,opacity=1,dashed=false){
    art.push('<path d="'+path+'" fill="none" stroke="'+color+'" stroke-width="'+width+'" opacity="'+opacity+'"'+(dashed?' stroke-dasharray="7 8"':'')+'/>');
  }
  function point(x:number,y:number,r:number,color=chalk,solid=false){
    art.push('<circle cx="'+x+'" cy="'+y+'" r="'+r+'" stroke="'+color+'" stroke-width="'+(r>13?4:2.7)+'" fill="'+(solid?color:paper)+'"/>');
  }
  function arrow(x:number,y:number,angle:number,color=chalk){
    art.push('<path d="M-22 -9 L0 0 L-22 9 L-17 0Z" fill="'+color+'" transform="translate('+x+' '+y+') rotate('+angle+')"/>');
  }
  function label(i:number,x:number,y:number,width:number,anchor='middle',color=chalk){
    const value=d.labels[i]?.trim();
    if(!value)return;
    const letters=Array.from(value);
    const rows=letters.length>7?[letters.slice(0,7).join(''),letters.slice(7,14).join('')]:[value];
    rows.forEach((row,j)=>{
      const size=Math.min(23,Math.floor(width/Array.from(row).length)-1);
      art.push('<text x="'+x+'" y="'+(y+size*.33+(j-(rows.length-1)/2)*(size+4))+'" font-size="'+size+'" text-anchor="'+anchor+'" fill="'+color+'">'+escapeXml(row)+'</text>');
    });
  }
  function hatch(x:number,y:number,angle:number,length:number){
    art.push('<g transform="translate('+x+' '+y+') rotate('+angle+')">');
    for(let i=0;i<length;i+=5)line('M'+i+' 0 l4 10',1.3,gold,.73);
    art.push('</g>');
  }
  switch(d.kind){
    case 'cycle':{
      line('M127 126 C186 12 407 23 437 143',5);
      arrow(440,151,73);
      line('M434 184 C377 293 155 277 123 158',5);
      arrow(121,150,-105);
      point(121,129,19);
      point(440,173,19);
      art.push('<rect x="261" y="118" width="38" height="38" fill="url(#light)"/>');
      label(0,91,57,150);label(1,474,241,142);
      label(2,280,193,194,'middle',gold);
      if(d.labels[3]){
        line('M170 225 Q122 252 32 266',2.6,chalk,.5,true);
        line('M127 232 l11 23',3,chalk,.6);label(3,22,197,119,'start');
      }
      break;
    }
    case 'contrast':{
      line('M60 144 C228 145 340 196 507 259',3.2,chalk,.5,true);
      line('M60 144 C221 143 358 133 490 53',6,'url(#light)');
      arrow(504,44,-32,gold);point(60,144,8,chalk,true);
      hatch(374,118,-26,96);
      label(0,400,49,195,'end',gold);
      label(1,521,176,166,'end');
      label(2,36,96,157,'start');label(3,154,229,145);
      break;
    }
    case 'tree':{
      line('M47 232 C149 236 242 186 291 150 Q391 83 506 83',5,'url(#light)');
      line('M253 175 Q337 133 453 236',3,chalk,.6,true);
      line('M292 150 Q331 125 335 43',2.4,chalk,.7);
      point(266,166,17);point(47,232,7,chalk,true);
      arrow(519,83,0,gold);point(451,235,10,gold);
      label(0,116,259,166);label(1,437,45,165,'middle',gold);label(2,456,267,172);label(3,123,137,166);
      break;
    }
    case 'confluence':{
      for(const y of [65,110,153,195,240])line('M22 '+y+' C78 '+y+' 81 153 131 153',2.3,chalk,.56);
      line('M137 153 H278 C371 153 371 49 506 49',5.2);
      arrow(521,49,0);
      line('M278 153 C380 153 385 251 519 251',2.6,chalk,.55,true);
      point(138,153,31);point(408,153,14,gold);
      label(0,136,227,166);
      label(1,268,92,165);label(2,447,187,153,'middle',gold);label(3,95,35,165);
      break;
    }
    case 'narrow':{
      line('M37 67 C182 67 185 135 279 135 S431 83 518 83',2.5,chalk,.7);
      line('M37 233 C182 233 185 165 279 165 S431 217 518 217',2.5,chalk,.7);
      for(let i=-2;i<=2;i++)line('M58 '+(150+26*i)+' C186 '+(150+26*i)+' 182 150 269 150',2,chalk,.4);
      line('M257 150 H500',5,gold);arrow(516,150,0,gold);
      hatch(240,113,0,77);hatch(240,177,0,77);
      label(0,97,36,161);label(1,462,260,162,'middle',gold);
      label(2,279,74,175);label(3,243,236,173);
      break;
    }
    case 'chain':{
      line('M57 209 C134 209 163 163 211 163 C264 163 267 128 330 128 S416 79 505 79',5,'url(#light)');
      arrow(521,79,0,gold);point(57,209,8,chalk,true);
      if(d.labels.length>2)point(211,163,14);
      if(d.labels.length>3)point(330,128,11,gold);
      hatch(414,104,-16,66);
      label(0,26,254,144,'start');
      if(d.labels.length>2)label(1,178,101,155);
      if(d.labels.length>3)label(2,335,194,166);
      label(d.labels.length-1,529,36,171,'end',gold);
      break;
    }
  }
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 300" width="560" height="300">'+
    '<defs><radialGradient id="board"><stop stop-color="#36443c"/><stop offset="1" stop-color="#202d29"/></radialGradient>'+
    '<linearGradient id="light"><stop stop-color="'+chalk+'"/><stop offset="1" stop-color="'+gold+'"/></linearGradient>'+
    '<filter id="paper"><feTurbulence type="fractalNoise" baseFrequency=".56" numOctaves="3" stitchTiles="stitch"/></filter></defs>'+
    '<rect width="560" height="300" fill="url(#board)"/><g font-family="Source Han Serif CN, Songti SC, SimSun, serif" letter-spacing="1" stroke-linecap="round" stroke-linejoin="round">'+art.join('')+
    '</g><rect width="560" height="300" opacity=".075" filter="url(#paper)"/></svg>';
}

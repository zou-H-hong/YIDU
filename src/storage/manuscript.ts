import {diagramSvg} from '../ai/diagram';
import type {Block,CanvasFile,Vec2} from '../store/types';
import {hashSeed} from '../utils/id';

export function safeName(name:string){
  let s=name.replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').trim().replace(/[. ]+$/,'')||'未命名';
  if(/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s))s='_'+s;
  return [...s].length>80?[...s].slice(0,56).join('')+'…'+[...s].slice(-20).join(''):s;
}
export const keyFor=(id:string)=>safeName(id).slice(0,20)+'-'+hashSeed(id).toString(36);
const plain=(s:string)=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/[\\*_[\]~\x60]/g,'\\$&');
const titleOf=(s:string)=>plain(s.replace(/\s+/g,' ').trim().slice(0,54));
const quote=(s:string)=>plain(s).split('\n').map(line=>'> '+line).join('\n');
const link=(label:string,path:string)=>'['+label+']('+path.replace(/[% #()[\]<>\\?]/g,c=>'%'+c.charCodeAt(0).toString(16))+')';

type Node={type?:string;text?:string;attrs?:{level?:number};content?:Node[];marks?:{type:string}[]};
function markdown(n:Node):string{
  if(n.type==='hardBreak')return '  \n';
  if(n.type==='horizontalRule')return '---';
  if(n.text){
    let s=plain(n.text);
    for(const mark of n.marks??[]){
      const wrap=({bold:'**',italic:'*',strike:'~~',code:'\x60'} as Record<string,string>)[mark.type];
      if(wrap)s=wrap+s+wrap;
      if(mark.type==='underline')s='<u>'+s+'</u>';
      if(mark.type==='highlight')s='<mark>'+s+'</mark>';
    }
    return s;
  }
  const parts=(n.content??[]).map(markdown);
  if(n.type==='heading')return '#'.repeat(Math.min(6,Math.max(1,n.attrs?.level??2)))+' '+parts.join('');
  if(n.type==='blockquote')return parts.join('\n\n').replace(/^/gm,'> ');
  if(n.type==='orderedList'||n.type==='bulletList')return parts.map((p,i)=>
    (n.type==='orderedList'?(i+1)+'. ':'- ')+p.replace(/\n/g,'\n  ')).join('\n');
  return parts.join(n.type==='doc'||n.type==='listItem'?'\n\n':'');
}

type Page={id:string;pos:Vec2;path:string;title:string;body:string;out:Map<string,string>;back:Map<string,string>};
export function manuscript(canvas:CanvasFile,originals:Map<string,string>,web:Map<string,string>){
  const files=new Map<string,string>(),pages=new Map<string,Page>();
  function add(id:string,pos:Vec2,category:string,label:string,body:string){
    const path=category+'/'+keyFor(id)+'.md';
    pages.set(id,{id,pos,path,title:category+' · '+(titleOf(label)||'未命名'),body,out:new Map(),back:new Map()});
  }
  function block(b:Block){
    const page=(type:string,title:string,body:string)=>add(b.id,b.pos,type,title,body);
    if(b.kind==='text'){
      const body=markdown(b.doc),gen=b.generation;
      if(!gen)return page('笔记',body.replace(/[*#_~\\]/g,''),body);
      const name=gen.bookmark.label+' '+gen.prompt;
      const uploads=(gen.images??[]).map(img=>'!'+link(titleOf(img.name),originals.get(img.path)!));
      add('ask-'+b.id,b.pos,'提问',name,[plain(gen.prompt),...uploads].join('\n\n'));
      const sources=gen.sources.map(s=>'- '+plain(s.label)+(s.excerpt?'\n\n'+quote(s.excerpt.text):''));
      const cites=gen.passages?.map(p=>'**'+plain(p.title)+'**\n\n'+quote(p.excerpt))??[];
      let figure='';
      if(gen.diagram){
        const svg=diagramSvg(gen.diagram);
        if(svg){
          const path='图解/'+keyFor(b.id)+'.svg';
          files.set(path,svg);figure='!'+link('概念图',path);
        }
      }
      return page('AI回答',name,['模型 · '+plain(gen.model),figure,body,
        ...(sources.length?['### 提问材料',...sources]:[]),...(cites.length?['### 原文依据',...cites]:[])].join('\n\n'));
    }
    if(b.kind==='quote')return page('摘录',b.quote,[
      plain([b.source.bookName,b.source.chapterTitle,b.source.pageLabel].filter(Boolean).join(' · ')),
      quote(b.quote),b.note?'**我的笔记**\n\n'+plain(b.note):''].filter(Boolean).join('\n\n'));
    if(b.kind==='ai-source')return page('资料',b.fileName,plain(b.rawText));
    const file=originals.get(b.assetRef.path)!;
    if(b.kind==='book'){
      const notes=b.annotations.map(a=>[plain([a.locator.chapterTitle,a.locator.pageLabel].filter(Boolean).join(' · ')),
        quote(a.anchor.exact),a.note&&plain(a.note)].filter(Boolean).join('\n\n'));
      const content=b.web?[
        /^https?:\/\//i.test(b.web.url)?link('原网页',b.web.url):'',
        b.web.linkOnly?'仅保留网址':web.get(b.assetRef.path)
      ].filter(Boolean).join('\n\n'):link('打开原件',file);
      return page('文档',b.fileName,[content,...(notes.length?['### 阅读标注',...notes]:[])].join('\n\n'));
    }
    const label=b.kind==='file'?b.fileName:b.kind==='image'?b.alt||'图片':'视频';
    page('附件',label,(b.kind==='image'?'!':'')+link(titleOf(label),file));
  }
  const placed=new Set(canvas.blocks.map(b=>b.id));
  const blocks=[...canvas.blocks,...(canvas.sidebarAnswers??[]).filter(b=>!placed.has(b.id))];
  blocks.forEach(block);
  canvas.groups.forEach((g,i)=>add(g.id,g,'群组',g.reading?.title??'群组 '+(i+1),''));
  function relate(from:string,to:string,reason:string){
    const a=pages.get(from),b=pages.get(to);
    if(!a||!b||a===b)return;
    a.out.set(to,reason);b.back.set(from,reason);
  }
  for(const b of blocks){
    if(b.kind==='quote')relate(b.bookBlockId,b.id,'摘录');
    if(b.kind==='book')for(const a of b.annotations)if(a.quoteBlockId)relate(b.id,a.quoteBlockId,'摘录');
    if(b.kind==='text'&&b.generation){
      const ask='ask-'+b.id;
      for(const s of b.generation.sources)relate(s.id,ask,'提问依据');
      for(const c of b.generation.passages??[])relate(c.bookId,ask,'原文依据');
      relate(ask,b.id,'回答');
    }
  }
  for(const g of canvas.groups)for(const id of g.blockIds)relate(g.id,id,'组内内容');
  for(const edge of canvas.edges){
    const a=edge.from.target,b=edge.to.target;
    if(a.type!=='point'&&b.type!=='point')relate(a.blockId,b.blockId,edge.label?.text|| (edge.kind==='ai'?'AI 关联':'连线'));
  }
  // 同层按画布位置排列。多来源问题等材料齐备后再出现，成环时以位置打破平局。
  const sorted=[...pages.values()].sort((a,b)=>a.pos.y-b.pos.y||a.pos.x-b.pos.x);
  const ordered:Page[]=[],seen=new Set<string>();
  const pending=new Map(sorted.map(p=>[p.id,p.back.size]));
  for(const root of [...sorted.filter(p=>!p.back.size),...sorted]){
    const stack=[root];
    while(stack.length){
      const p=stack.pop()!;
      if(seen.has(p.id))continue;
      seen.add(p.id);ordered.push(p);
      for(const id of [...p.out.keys()].reverse()){
        const count=pending.get(id)!-1;pending.set(id,count);
        if(!count)stack.push(pages.get(id)!);
      }
    }
  }
  const all=['# '+plain(canvas.meta.title||'未命名画布'),ordered.map(p=>'- '+link(p.title,p.path)).join('\n')];
  for(const p of ordered){
    const list=(refs:Map<string,string>,prefix:string)=>[...refs].map(([id,reason])=>{
      const other=pages.get(id)!;
      return '- '+prefix+' · '+plain(reason)+' · '+link(other.title,other.path);
    });
    const refs=[...list(p.back,'来源'),...list(p.out,'关联')];
    const text=[p.body,...(refs.length?['### 双向链接',refs.join('\n')]:[])].join('\n\n');
    files.set(p.path,'# '+p.title+'\n\n[返回总稿](../总稿.md)\n\n'+text.replace(/\]\((?=(?:原件|网页图片|图解|笔记|提问|AI回答|文档|摘录|附件|资料|群组)\/)/g,'](../')+'\n');
    all.push('## '+link(p.title,p.path),text);
  }
  const marks=canvas.icons.filter(i=>i.bookmark).map(i=>'- '+plain(i.bookmark!.label));
  if(marks.length)all.push('## 画布标记',marks.join('\n'));
  if(canvas.annotations.length)all.push('## 画布批注',...canvas.annotations.map(a=>plain(a.body)));
  files.set('总稿.md',all.join('\n\n')+'\n');
  return files;
}

import {getEditor} from '../editor/editorRegistry';
import {hitRange} from '../canvas/search';
import {useCanvasStore} from '../store/canvasStore';
import type {Excerpt} from './branch';

export function locateExcerpt(id:string,excerpt:Excerpt){
  const editor=getEditor(id);
  if(!editor||editor.isDestroyed)return;
  const {doc}=editor.state;
  const {from,to,text}=excerpt;
  const root=editor.view.dom;
  const scroller=root.closest<HTMLElement>('.text-content');
  if(!scroller||!text)return;
  let range:Range|undefined;
  if(from>=0&&to>from&&to<=doc.content.size&&doc.textBetween(from,to,'\n').startsWith(text)){
    const a=editor.view.domAtPos(from),b=editor.view.domAtPos(to);
    range=document.createRange();
    range.setStart(a.node,a.offset);
    range.setEnd(b.node,b.offset);
  }else{
    // 原文前面增删过内容时，仅在选文仍唯一匹配的情况下定位。
    const needle=text.replace(/\n/g,'');
    const full=root.textContent;
    const start=full.indexOf(needle);
    if(!needle||start<0||start!==full.lastIndexOf(needle))return;
    range=hitRange({element:root,start,end:start+needle.length});
  }
  if(!range)return;
  const zoom=useCanvasStore.getState().viewport.zoom;
  const top=range.getBoundingClientRect().top-scroller.getBoundingClientRect().top;
  scroller.scrollTop+=top/zoom-scroller.clientHeight*.25;
  if(!CSS.highlights)return;
  const mark=new Highlight(range);
  CSS.highlights.set('ai-excerpt',mark);
  window.setTimeout(()=>{if(CSS.highlights.get('ai-excerpt')===mark)CSS.highlights.delete('ai-excerpt')},2600);
}

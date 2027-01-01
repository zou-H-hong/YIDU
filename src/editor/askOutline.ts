import {Extension} from '@tiptap/core';
import {Plugin,PluginKey} from '@tiptap/pm/state';
import {Decoration,DecorationSet} from '@tiptap/pm/view';
import {getEditor} from './editorRegistry';

const key=new PluginKey<DecorationSet>('askOutline');
export const AskOutline=Extension.create({
  name:'askOutline',
  addProseMirrorPlugins(){
    return [new Plugin({
      key,
      state:{
        init:()=>DecorationSet.empty,
        apply(tr,prev){
          const value=tr.getMeta(key);
          if(value===undefined)return prev.map(tr.mapping,tr.doc);
          if(!value||value.to>tr.doc.content.size)return DecorationSet.empty;
          return DecorationSet.create(tr.doc,[Decoration.inline(value.from,value.to,{class:'ask-outline'})]);
        }
      },
      props:{decorations:state=>key.getState(state)}
    })];
  }
});
export function outline(id:string,range:{from:number;to:number}|null){
  const editor=getEditor(id);
  if(editor&&!editor.isDestroyed)editor.view.dispatch(editor.state.tr.setMeta(key,range).setMeta('addToHistory',false));
}

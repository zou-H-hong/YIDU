import {area} from '../canvas/CanvasNavigation';
import {centerOf,focusAt} from '../canvas/coords';
import {getBlockWorldRect} from '../edges/edgeGeometry';
import {useReaderStore} from '../reader/readerStore';
import {useCanvasStore} from '../store/canvasStore';
import {onAiLayer,type KnowledgeSource} from '../store/types';
import {openCanvas,useLibrary} from '../storage/useAutosave';
import {locateExcerpt} from '../ai/locateExcerpt';
import {fail,notify,panel,resolveRef,unpackReference,useKB,type Row} from './library';

export const referenceId=(row:Row)=>'kb:'+JSON.stringify([row.canvas,row.block]);
export function referenceRow(id:string){
  const ref=unpackReference(id);
  if(ref)return resolveRef(ref.canvas,ref.block);
}
export function jump(ref:Pick<KnowledgeSource,'canvas'|'block'|'excerpt'>){
  const target=resolveRef(ref.canvas,ref.block);
  void locate({...ref,canvas:target?.canvas??ref.canvas}).catch(fail);
}
const frame=()=>new Promise<void>(done=>requestAnimationFrame(()=>done()));
async function locate({canvas,block,excerpt}:Pick<KnowledgeSource,'canvas'|'block'|'excerpt'>){
  if(canvas!==useLibrary.getState().active){
    useKB.setState({back:useLibrary.getState().active});
    await openCanvas(canvas);
    if(canvas!==useLibrary.getState().active)throw Error('来源画布已移除或正在切换');
  }
  panel();
  await frame();
  const st=useCanvasStore.getState();
  if(canvas!==useLibrary.getState().active)return;
  st.setEditingBlock(null);
  const b=st.getBlock(block);
  if(!b){
    if(st.sidebarAnswers.some(a=>a.id===block)){
      window.dispatchEvent(new Event('knowledge-show-chat'));
      await frame();await frame();
      document.getElementById('reply-'+block)?.scrollIntoView({block:'center'});
    }else notify('原始内容已移除，收录的文字仍保留');
    return;
  }
  if(b.kind==='book'&&excerpt){
    useReaderStore.getState().locate({bookId:block,title:b.fileName,section:excerpt.section??0,
      offset:excerpt.from,needle:excerpt.text,excerpt:excerpt.text});
    return;
  }
  const layer=onAiLayer(b)?'ai':'mine';
  if(!st.layers[layer])st.toggleLayer(layer);
  st.setSelection({type:'block',blockIds:[block]});
  await frame();
  if(canvas!==useLibrary.getState().active)return;
  const box=getBlockWorldRect(b),view=area();
  st.setViewport(focusAt(view,centerOf(box),Math.min(1,view.w/box.w,view.h/box.h)));
  if(excerpt&&b.kind==='text'){
    await frame();
    locateExcerpt(block,excerpt);
  }
}

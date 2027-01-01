import type {Citation} from './libraryIndex';
import { create } from 'zustand';
import {useCanvasStore} from '../store/canvasStore';
import type { BlockId, BookBlockData } from '../store/types';

export type ReadingPoint={
  bookId:BlockId;
  position:string;
  label:string;
  percent?:number;
  pdfOffset?:{x:number;y:number};
  textAnchor?:{offset:number;layout:string};
};
type LivePoint=ReadingPoint & {capture?:()=>ReadingPoint['textAnchor']};

// 滚动时立即更新指示，停下后才写入画布。跳转和关书前先保存最后一帧。
let timer:number|undefined;
let pending:ReadingPoint|null=null;
export function flushProgress(){
  window.clearTimeout(timer);
  const point=pending;
  pending=null;
  if(!point)return;
  const st=useCanvasStore.getState();
  const book=st.getBlock(point.bookId);
  if(book?.kind==='book' && book.position!==point.position)
    st.updateBlock(book.id,{position:point.position});
}

export function textPosition(position:string){
  if(typeof position!=='string')return null;
  const [kind,start,ratio,percent]=position.split(':');
  if(kind!=='txt'||!Number.isSafeInteger(+start)||+start<0||!(+ratio>=0&&+ratio<=1)||!(+percent>=0&&+percent<=100))return null;
  return {start:+start,ratio:+ratio,percent:+percent};
}

function savedPoint(book:BookBlockData):ReadingPoint|null{
  const {position,id:bookId}=book;
  if(!position)return null;
  if(book.format==='pdf')return {bookId,position,label:'第 '+position+' 页'};
  if(book.format==='epub')return {bookId,position,label:''};
  const saved=textPosition(position);
  return saved && {bookId,position,label:saved.percent+'%',percent:saved.percent};
}

function beforeLookup(state:ReaderState,id:BlockId){
  flushProgress();
  if(state.returnPoint)return state.returnPoint;
  if(state.live){
    const {capture,...point}=state.live;
    return capture?{...point,textAnchor:capture()}:point;
  }
  const book=useCanvasStore.getState().getBlock(state.openBookId??id);
  return book?.kind==='book'?savedPoint(book):null;
}

// 回翻一小段时显示的百分比可能完全相同，比较实际文档位置。
function isEarlier(point:ReadingPoint,previous:ReadingPoint){
  if(point.position.startsWith('txt:')){
    const a=textPosition(point.position),b=textPosition(previous.position);
    return !!a && !!b && (a.start===b.start?a.ratio<b.ratio:a.start<b.start);
  }
  if(point.pdfOffset){
    return point.position===previous.position
      ? point.pdfOffset.y<(previous.pdfOffset?.y??0)
      : Number(point.position)<Number(previous.position);
  }
  return false;
}

interface ReaderState {
  /** 当前打开的书块（null=面板关闭） */
  openBookId: BlockId | null;
  /** 面板宽度（px，可拖分隔条） */
  panelWidth: number;
  /** 请求跳转到某标注（书内滚动+闪烁） */
  jumpToAnnotationId: string | null;
  /** 书内标注渲染版本（标注增删时 bump） */
  annotationVersion: number;
  live:LivePoint|null;
  /** 本次阅读中手动往前翻之前的最远位置，不改变关书时的续读规则。 */
  backtrack:ReadingPoint|null;
  returnPoint:ReadingPoint|null;
  restore:ReadingPoint|null;
  report:(point:LivePoint,earlier?:(point:ReadingPoint,previous:ReadingPoint)=>boolean)=>void;
  review:()=>void;
  resume:()=>void;
  continueHere:()=>void;

  passage: Citation|null;
  locate: (p:Citation|null)=>void;
  openBook: (id: BlockId) => void;
  close: () => void;
  setPanelWidth: (w: number) => void;
  jumpToAnnotation: (id: string | null,bookId?:BlockId) => void;
  bumpAnnotations: () => void;
}

export const useReaderStore = create<ReaderState>((set,get) => ({
  openBookId: null,
  panelWidth: Math.round(typeof window !== 'undefined' ? Math.max(320, Math.min(720, window.innerWidth * 0.45)) : 640),
  jumpToAnnotationId: null,
  annotationVersion: 0,
  live:null,backtrack:null,returnPoint:null,restore:null,
  report:(point,earlier=isEarlier)=>{
    const s=get();
    if(point.bookId!==s.openBookId||s.restore)return;
    if(s.returnPoint){set({live:point});return}
    const latest=s.backtrack??s.live;
    const backtrack=latest?.bookId===point.bookId && earlier(point,latest)?latest:null;
    set({live:point,backtrack});
    pending=point;
    window.clearTimeout(timer);
    timer=window.setTimeout(flushProgress,350);
  },
  review:()=>{
    const s=get();
    if(s.openBookId)set({returnPoint:beforeLookup(s,s.openBookId)});
  },
  resume:()=>{
    const {returnPoint,backtrack}=get();
    const point=returnPoint??backtrack;
    if(!point)return;
    set({openBookId:point.bookId,returnPoint:null,backtrack:returnPoint?backtrack:null,
      restore:point,live:point,passage:null,jumpToAnnotationId:null});
  },
  continueHere:()=>{
    const point=get().live;
    set({returnPoint:null,backtrack:null,passage:null,jumpToAnnotationId:null});
    if(point)get().report(point);
  },

  passage:null,
  locate:passage=>{
    if(!passage){set({passage});return}
    const s=get();
    set({passage,openBookId:passage.bookId,jumpToAnnotationId:null,restore:null,
      live:s.openBookId===passage.bookId?s.live:null,returnPoint:beforeLookup(s,passage.bookId)});
  },
  openBook:id=>{
    const s=get();
    if(s.openBookId===id){
      if(s.returnPoint?.bookId===id)s.resume();
      return;
    }
    flushProgress();
    set({openBookId:id,passage:null,jumpToAnnotationId:null,live:null,backtrack:null,returnPoint:null,restore:null});
  },
  close:()=>{
    flushProgress();
    set({openBookId:null,passage:null,jumpToAnnotationId:null,live:null,backtrack:null,returnPoint:null,restore:null});
  },
  setPanelWidth: (w) => set({ panelWidth: Math.min(window.innerWidth, Math.max(320, w)) }),
  jumpToAnnotation:(id,bookId)=>{
    const s=get(),target=bookId??s.openBookId;
    if(!id||!target){set({jumpToAnnotationId:null});return}
    set({passage:null,jumpToAnnotationId:id,openBookId:target,restore:null,
      live:s.openBookId===target?s.live:null,returnPoint:beforeLookup(s,target)});
  },
  bumpAnnotations: () => set((s) => ({ annotationVersion: s.annotationVersion + 1 })),
}));

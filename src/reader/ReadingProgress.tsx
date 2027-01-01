import {useCanvasStore} from '../store/canvasStore';
import {useReaderStore} from './readerStore';

export function ReadingShortcut({paper}:{paper:string}){
  const target=useReaderStore(s=>s.returnPoint??s.backtrack);
  const label=useReaderStore(s=>(s.returnPoint??s.backtrack??s.live)?.label);
  const other=useReaderStore(s=>target&&target.bookId!==s.openBookId?target.bookId:null);
  const book=useCanvasStore(s=>other?s.getBlock(other):null);
  const hint=[target?'回到最新进度':'已在最新进度',book?.kind==='book'&&book.fileName,label].filter(Boolean).join(' · ');
  return <button type="button" className="reader-shortcut" aria-label={hint} aria-disabled={!target}
    style={{backgroundColor:paper}} onClick={()=>useReaderStore.getState().resume()}>
    <svg viewBox="0 0 24 24" width="18" height="18" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" fill="none" aria-hidden="true">
      <path d="M5 11V4.5A1.5 1.5 0 0 1 6.5 3h11A1.5 1.5 0 0 1 19 4.5V21l-6-4"/>
      <path d="M3 18v-2a3 3 0 0 1 3-3h8m-3.5-3.5L14 13l-3.5 3.5"/>
    </svg>
  </button>;
}

export function ResumeReading(){
  const point=useReaderStore(s=>s.returnPoint);
  const book=useCanvasStore(s=>point?s.getBlock(point.bookId):null);
  if(!point||book?.kind!=='book')return null;
  const title='回到最新进度 · '+book.fileName+(point.label?' · '+point.label:'');
  return <div className="reader-resume">
    <button className="reader-return" title={title} aria-label={title}
      onClick={()=>useReaderStore.getState().resume()}>
      <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M6 2 2 6l4 4M2 6h7a4 4 0 0 1 0 8H7"/>
      </svg>
      回到进度 {point.label}
    </button>
    <button className="reader-continue" title="将当前位置设为最新进度" onClick={()=>useReaderStore.getState().continueHere()}>从这里读</button>
  </div>;
}

export function ProgressTrack({percent,bookId}:{percent:number;bookId:string}){
  const point=useReaderStore(s=>s.returnPoint);
  const mark=point?.bookId===bookId?point.percent:undefined;
  return <>
    <div className="reader-progress-fill" style={{width:percent+'%'}}/>
    {mark!=null&&<span className="reader-progress-mark" style={{left:mark+'%'}} title={'最新进度 '+mark+'%'}/>}
  </>;
}

import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {TextLayer, type PDFDocumentProxy} from 'pdfjs-dist';
import {openPdf} from './pdfSource';
import type { BookBlockData } from '../store/types';
import {assetStore} from '../assets/assetStore';
import {ProgressTrack} from './ReadingProgress';
import {useReaderStore} from './readerStore';
import {usePageMarks} from './pageMarks';

type Props={book:BookBlockData;mode:'scroll'|'pages'};

function Page({pdf,n,width,ratio,register}:{pdf:PDFDocumentProxy;n:number;width:number;ratio:number;
  register:ReturnType<typeof usePageMarks>['register']}) {
  const el=useRef<HTMLDivElement>(null);
  const [visible,setVisible]=useState(false);
  const [aspect,setAspect]=useState(ratio);
  const [error,setError]=useState(false);
  useEffect(()=>{
    const node=el.current!;
    const io=new IntersectionObserver(entries=>setVisible(entries[0].isIntersecting),
      {root:node.parentElement,rootMargin:'850px 0px'});
    io.observe(node);
    return ()=>io.disconnect();
  },[]);
  useEffect(()=>{
    if(!visible || !width)return;
    const node=el.current!;
    let alive=true;
    let cancel=()=>{};
    setError(false);
    void pdf.getPage(n).then(async page=>{
      if(!alive)return;
      const base=page.getViewport({scale:1});
      const scale=width/base.width;
      const view=page.getViewport({scale});
      setAspect(view.height/view.width);
      const canvas=document.createElement('canvas');
      const text=document.createElement('div');
      text.className='pdf-text';
      text.style.setProperty('--scale-factor',String(scale));
      const dpr=Math.min(window.devicePixelRatio||1,2,Math.sqrt(12000000/(view.width*view.height)));
      canvas.width=Math.floor(view.width*dpr);
      canvas.height=Math.floor(view.height*dpr);
      node.replaceChildren(canvas,text);
      const rendering=page.render({canvasContext:canvas.getContext('2d')!,viewport:view,transform:[dpr,0,0,dpr,0,0]});
      const layer=new TextLayer({textContentSource:page.streamTextContent(),viewport:view,container:text});
      let detach: (()=>void)|undefined;
      cancel=()=>{detach?.();rendering.cancel();layer.cancel();canvas.width=0;node.replaceChildren()};
      await Promise.all([rendering.promise,layer.render().then(()=>{
        if(alive)detach=register(text,String(n),'第 '+n+' 页');
      }).catch(()=>{})]);
    }).catch(()=>{if(alive)setError(true)});
    return ()=>{alive=false;cancel()};
  },[pdf,n,visible,width,register]);
  return <div className="pdf-page" data-page={n} style={{width,height:Math.round(width*aspect)}} ref={el}>
    {error && <span>本页暂时无法显示</span>}
  </div>;
}

export default function PdfRenderer({book,mode}:Props) {
  const [pdf,setPdf]=useState<PDFDocumentProxy>();
  const [ratio,setRatio]=useState(1.414);
  const [error,setError]=useState('');
  const [size,setSize]=useState({w:0,h:0});
  const [zoom,setZoom]=useState(1);
  const [page,setPage]=useState(Math.max(1,Number(book.position)||1));
  const [input,setInput]=useState('');
  const sc=useRef<HTMLDivElement>(null);
  const last=useRef(0);
  const focus=useRef<{n:string;x:number;y:number;left:number;top:number}|null>(null);
  const {register,actions}=usePageMarks(book);
  const passage=useReaderStore(s=>s.passage);
  const jump=useReaderStore(s=>s.jumpToAnnotationId);
  const restore=useReaderStore(s=>s.restore);
  const percent=pdf?Math.round(page/pdf.numPages*100):0;
  const paged=mode==='pages';
  const width=Math.round(Math.max(100,Math.min(size.w-36,paged?(size.h-28)/ratio:Infinity))*zoom);
  useEffect(()=>{
    const blob=assetStore.get(book.assetRef.path);
    if(!blob){setError('找不到原始 PDF 文件，请重新打开文件夹');return}
    let alive=true;
    const {task:job,close}=openPdf(blob);
    void job.promise.then(async doc=>{
      const first=await doc.getPage(1);
      if(!alive)return;
      const v=first.getViewport({scale:1});
      setRatio(v.height/v.width);
      setPage(p=>Math.min(doc.numPages,p));
      setPdf(doc);
    }).catch(e=>{if(alive)setError(e.name==='PasswordException'?'这份 PDF 需要密码，请先解锁':'无法解析这份 PDF')});
    return ()=>{alive=false;close()};
  },[book.assetRef.path]);
  useEffect(()=>{
    if(!sc.current)return;
    const ro=new ResizeObserver(([entry])=>setSize({w:entry.contentRect.width,h:entry.contentRect.height}));
    ro.observe(sc.current);return ()=>ro.disconnect();
  },[]);
  const go=(value:number,smooth=false)=>{
    const root=sc.current;
    if(!root||!pdf)return;
    const n=Math.min(pdf.numPages,Math.max(1,Math.round(value)||1));
    setPage(n);
    const item=root.querySelector<HTMLElement>('[data-page="'+n+'"]');
    root.scrollTo({top:paged?0:(item?.offsetTop??12)-12,left:0,behavior:smooth?'smooth':'instant'});
  };
  // 放大时固定指针下的图文，跨页和改变窗口尺寸时才重新对齐页首。
  useLayoutEffect(()=>{
    if(!pdf)return;
    const f=focus.current,root=sc.current;
    focus.current=null;
    const pageEl=f && root?.querySelector<HTMLElement>('[data-page="'+f.n+'"]');
    if(!f || !pageEl || !root){go(page);return}
    root.scrollTo({left:pageEl.offsetLeft+pageEl.offsetWidth*f.x-f.left,
      top:pageEl.offsetTop+pageEl.offsetHeight*f.y-f.top,behavior:'instant'});
  },[pdf,mode,width]);
  useLayoutEffect(()=>{
    if(pdf&&passage){go(passage.section);return}
    if(!pdf||!jump)return;
    const section=book.annotations.find(a=>a.id===jump)?.locator.section;
    if(section)go(Number(section));
  },[pdf,jump,passage]);
  const report=(n:number)=>{
    const root=sc.current;
    if(!pdf||!root)return;
    const item=root.querySelector<HTMLElement>('[data-page="'+n+'"]');
    if(!item?.offsetHeight)return;
    useReaderStore.getState().report({
      bookId:book.id,position:String(n),label:'第 '+n+' 页',percent:Math.round(n/pdf.numPages*100),
      pdfOffset:{x:root.scrollLeft/item.offsetWidth,y:(root.scrollTop-item.offsetTop+12)/item.offsetHeight},
    });
  };
  useLayoutEffect(()=>{
    if(!pdf||!size.w||!sc.current)return;
    if(restore){
      const n=Math.max(1,Math.min(pdf.numPages,Number(restore.position)||1));
      if(page!==n){setPage(n);return}
      const item=sc.current.querySelector<HTMLElement>('[data-page="'+n+'"]');
      if(!item)return;
      const {x,y}=restore.pdfOffset??{x:0,y:0};
      sc.current.scrollTo({top:item.offsetTop-12+y*item.offsetHeight,left:x*item.offsetWidth,behavior:'instant'});
      useReaderStore.setState({restore:null});
    }
    report(page);
  },[pdf,page,restore,width,mode]);
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if(e.defaultPrevented||(e.target as Element).closest('input,select,textarea,.ProseMirror,.reader-zoom'))return;
      const dir=['PageDown','ArrowRight'].includes(e.key)?1:['PageUp','ArrowLeft'].includes(e.key)?-1:0;
      if(dir){e.preventDefault();go(page+dir,true)}
    };
    window.addEventListener('keydown',key);
    return ()=>window.removeEventListener('keydown',key);
  });
  const scale=(by:number,clientX?:number,clientY?:number)=>{
    const root=sc.current;
    const next=Math.max(.5,Math.min(4,zoom*by));
    if(!root || next===zoom)return;
    const r=root.getBoundingClientRect();
    const x=clientX??r.left+root.clientWidth/2,y=clientY??r.top+root.clientHeight/2;
    const p=document.elementFromPoint(x,y)?.closest<HTMLElement>('[data-page]');
    if(p && root.contains(p)){
      const rect=p.getBoundingClientRect();
      focus.current={n:p.dataset.page!,x:(x-rect.left)/rect.width,y:(y-rect.top)/rect.height,left:x-r.left,top:y-r.top};
    }
    setZoom(next);
  };
  useEffect(()=>{
    const el=sc.current;
    const wheel=(e:WheelEvent)=>{
      if(!e.ctrlKey)return;
      e.preventDefault();
      scale(e.deltaY>0?.9:1.1,e.clientX,e.clientY);
    };
    el?.addEventListener('wheel',wheel,{passive:false});
    return ()=>el?.removeEventListener('wheel',wheel);
  },[zoom]);
  return <div className="pdf-shell">
    <div className="reader-nav-bar">
      <button className="tool-btn" title="上一页" disabled={page<=1} onClick={()=>go(page-1,true)}>‹</button>
      <input aria-label="PDF 页码" value={input||String(page)} onFocus={e=>e.target.select()}
        onChange={e=>setInput(e.target.value.replace(/\D/g,''))}
        onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}
        onBlur={()=>{if(input)go(Number(input));setInput('')}} />
      <span>/ {pdf?.numPages??'–'}</span>
      <button className="tool-btn" title="下一页" disabled={page>=(pdf?.numPages??1)} onClick={()=>go(page+1,true)}>›</button>
      <button className="tool-btn" title="缩小页面" onClick={()=>scale(1/1.25)}>−</button>
      <button className="tool-btn" title="恢复适配" onClick={()=>setZoom(1)}>{Math.round(zoom*100)}%</button>
      <button className="tool-btn" title="放大页面" onClick={()=>scale(1.25)}>＋</button>
      {pdf&&<span className="reader-progress-label" title="当前阅读进度">{percent}%</span>}
    </div>
    <div className="reader-progress-line" role="progressbar" aria-label="当前阅读进度" aria-valuenow={percent}>
      <ProgressTrack percent={percent} bookId={book.id}/>
    </div>
    {error && <div className="reader-missing">{error}</div>}
    <div ref={sc} className="pdf-scroll"
      onScroll={e=>{
        const root=e.currentTarget;
        if(!paged&&pdf){
          const r=root.getBoundingClientRect();
          const p=document.elementFromPoint(r.left+r.width/2,r.top+r.height*.45)?.closest<HTMLElement>('[data-page]');
          if(p){const n=Number(p.dataset.page);setPage(n);report(n)}
        }else report(page);
      }}
      onWheel={e=>{
        const root=e.currentTarget;
        if(e.ctrlKey)return;
        if(!paged || !e.deltaY)return;
        const bottom=root.scrollTop+root.clientHeight>=root.scrollHeight-2;
        if((e.deltaY>0?bottom:root.scrollTop<2)&&Date.now()-last.current>320){
          last.current=Date.now();go(page+Math.sign(e.deltaY));
        }
      }}
      onDoubleClick={e=>{
        if((e.target as Element).closest('.pdf-text span'))return;
        scale(zoom>1?1/zoom:2/zoom,e.clientX,e.clientY);
      }}>
      {!pdf&&!error && <div className="reader-missing">加载 PDF…</div>}
      {pdf&&size.w>0 && Array.from({length:paged?1:pdf.numPages},(_,i)=>{
        const n=paged?page:i+1;
        return <Page key={n} pdf={pdf} n={n} width={width} ratio={ratio} register={register}/>;
      })}
    </div>
    {actions}
  </div>;
}

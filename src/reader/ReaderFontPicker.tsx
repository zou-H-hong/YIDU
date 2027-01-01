import {useRef,useState} from 'react';
import {addFont,removeFont,categories,installPreviews,sampleStack,readerFonts,userFonts,type ReaderFont} from './readerFonts';

type LocalFace={family:string;style:string};
const queryFonts=(window as Window & {queryLocalFonts?:()=>Promise<LocalFace[]>}).queryLocalFonts;

export function ReaderFontPicker({font,choose}:{font:ReaderFont;choose:(id:ReaderFont)=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const file=useRef<HTMLInputElement>(null);
  const [group,setGroup]=useState<typeof categories[number]>('全部');
  const [local,setLocal]=useState(false);
  const current=[...readerFonts,...userFonts].find(f=>f.value===font)??readerFonts[0];
  function open(){
    installPreviews();
    setGroup('全部');setLocal(font.startsWith('user-'));
    setFilter('');setError('');
    dialog.current?.showModal();
  }
  function apply(id:ReaderFont){
    choose(id);
    dialog.current?.close();
  }
  const [saved,setSaved]=useState(userFonts);
  const [families,setFamilies]=useState<Map<string,boolean>>();
  const [filter,setFilter]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  async function list(){
    if(!queryFonts)return;
    setBusy(true);setError('');
    try{
      const entries=new Map<string,boolean>();
      for(const {family,style} of await queryFonts.call(window)){
        if(!family||family.startsWith('@'))continue;
        entries.set(family,!!entries.get(family)||/^(bold|粗体)$/i.test(style));
      }
      if(!entries.size)throw Error();
      setFamilies(entries);
    }catch{setError('未能读取电脑字体，可以直接选择字体文件。')}
    finally{setBusy(false)}
  }
  async function add(input:File|string){
    setBusy(true);setError('');
    try{
      const id=await addFont(input,typeof input==='string'&&families?.get(input));
      setSaved(userFonts);
      apply(id);
    }catch(e){setError(e instanceof Error?e.message:'未能保存字体')}
    finally{setBusy(false)}
  }
  return <>
    <button className="tool-select font-opener" title="阅读字体" aria-label={'阅读字体，'+current.label}
      aria-haspopup="dialog" value={font} onClick={open}>
      <span>{current.label}</span>
      <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden><path d="m2 4 4 4 4-4" stroke="currentColor" strokeWidth="1.3"/></svg>
    </button>
    <dialog className="reader-font-dialog" ref={dialog} aria-label="阅读字体"
      onKeyDown={e=>{
        e.stopPropagation();
        if(e.key==='Escape'&&!e.nativeEvent.isComposing){
          e.preventDefault();
          if(!busy)dialog.current?.close();
        }
      }} onCancel={e=>{if(busy)e.preventDefault()}}
      onClick={e=>{
        if(e.target!==e.currentTarget||busy)return;
        const r=e.currentTarget.getBoundingClientRect();
        if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.current?.close();
      }}>
      <header>
        <button disabled={busy} aria-label="关闭字体管理" onClick={()=>dialog.current?.close()}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden><path d="m4 8 8 8 8-8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
        </button>
        <strong>{local?'电脑字体':'字体'}</strong>
        <span title={current.label}>当前选择 · {current.label}</span>
      </header>
      {!local?<section>
        <div className="font-groups" role="group" aria-label="字体分类">
          {categories.map(c=><button key={c} aria-pressed={c===group} onClick={()=>setGroup(c)}>
            {c}<span>({readerFonts.filter(f=>c==='全部'||f.category===c).length})</span>
          </button>)}
        </div>
        <div className="font-grid">
          {readerFonts.filter(f=>group==='全部'||f.category===group).map(f=>
            <button key={f.value} data-font={f.value} aria-pressed={f.value===font}
              style={{fontFamily:sampleStack(f)}} onClick={()=>apply(f.value)}>{f.label}</button>
          )}
        </div>
        <footer><span>SIL OFL 1.1</span>
          <button className="font-local" onClick={()=>setLocal(true)}>电脑字体{saved.length?' ('+saved.length+')':''}
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden><path d="m6 3 5 5-5 5" stroke="currentColor" strokeWidth="1.5"/></svg>
          </button>
        </footer>
      </section>:<section>
      <div className="font-actions">
        {queryFonts&&!families&&<button disabled={busy} onClick={list}>选择已安装字体</button>}
        <button disabled={busy} onClick={()=>file.current?.click()}>导入字体文件</button>
        <input ref={file} hidden type="file" accept=".ttf,.otf,.woff,.woff2" onChange={e=>{
          const picked=e.target.files?.[0];e.target.value='';
          if(picked)void add(picked);
        }}/>
      </div>
      <p>支持 TTF、OTF、WOFF 和 WOFF2。仅在当前浏览器使用，不上传字体。</p>
      {error&&<p role="alert">{error}</p>}
      {families&&<>
        <input type="search" aria-label="搜索电脑字体" placeholder="搜索字体名称" value={filter} onChange={e=>setFilter(e.target.value)}/>
        <div className="font-families">
          {[...families.keys()].filter(f=>f.toLowerCase().includes(filter.trim().toLowerCase())).sort((a,b)=>a.localeCompare(b,'zh')).map(f=>
            <button key={f} disabled={busy} onClick={()=>add(f)}>{f}<span style={{fontFamily:f}}>阅读 Aa</span></button>)}
        </div>
      </>}
      {!!saved.length&&<div className="font-saved">
        {saved.map(f=><div key={f.value}><button className="font-reuse" aria-pressed={f.value===font} disabled={busy} onClick={()=>apply(f.value)}>{f.label}</button>
          <button className="font-remove" disabled={busy} title="从阅读器移除，不影响电脑上的原文件" onClick={async()=>{
            try{
              await removeFont(f);
              setSaved(userFonts);
              if(font===f.value)choose('song');
            }catch{setError('未能移除字体')}
          }}>移除</button>
        </div>)}
      </div>}
      <footer><button disabled={busy} onClick={()=>setLocal(false)}>‹　内置字体</button></footer>
      </section>}
    </dialog>
  </>;
}

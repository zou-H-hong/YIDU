import type {ReadMode} from './reading';

export function ReadChoice({mode,busy,setMode}:{mode:ReadMode;busy:boolean;setMode:(mode:ReadMode)=>void}){
  return <div className="read-choice">
    <select aria-label="阅读范围" disabled={busy} value={mode} onChange={e=>setMode(e.target.value as ReadMode)}>
      <option value="local">检索原文</option>
      <option value="plan">AI 自主阅读</option>
      <option value="notes">仅书名与标注</option>
    </select>
    <small>{mode==='plan'?'先发目录选章，再发节选回答 · 2 次':mode==='local'?'本地查找，发送相关节选 · 1 次':'不发送书内其他原文'}</small>
  </div>;
}

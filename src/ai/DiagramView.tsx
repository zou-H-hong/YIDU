import {diagramSvg,type Diagram} from './diagram';
export function DiagramView({value}:{value?:Diagram}){
  if(!value)return null;
  const svg=diagramSvg(value);
  if(!svg)return null;
  const url='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
  return <a className="concept-figure" download="概念图.svg" href={url} title="下载 SVG 图解"
    onPointerDown={e=>e.stopPropagation()} onClick={e=>e.stopPropagation()} onDoubleClick={e=>e.stopPropagation()}>
    <img src={url} alt={value.labels.join('、')} draggable={false}/><span>SVG ↓</span>
  </a>;
}

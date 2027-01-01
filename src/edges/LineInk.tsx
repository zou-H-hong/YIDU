import type { Edge, LineCap, Vec2 } from '../store/types';
import type { EdgeCurve } from './edgeGeometry';

export const capNames = {
  none: '无', arrow: '箭头', triangle: '实心箭头', dot: '圆点', ring: '空心圆', bar: '短杠',
} as const;

// 以端点为原点，沿本端切线计算。预览、已绘制的线及工具菜单使用同一套几何。
function capPath(type: LineCap, p: Vec2, angle: number, width: number, span: number) {
  const size = Math.min(span * .25, 7 + width * 3, 17);
  const xy = (along: number, across: number) =>
    `${p.x - Math.cos(angle)*along - Math.sin(angle)*across} ${p.y - Math.sin(angle)*along + Math.cos(angle)*across}`;
  const tip = xy(0,0);
  const r = Math.min(size*.45, 2 + width*1.1);
  switch (type) {
    case 'none': return '';
    case 'dot': case 'ring':
      return `M${p.x-r} ${p.y}a${r} ${r} 0 1 0 ${r*2} 0a${r} ${r} 0 1 0 ${-r*2} 0Z`;
    case 'bar': return `M${xy(0,-size*.49)} L${xy(0,size*.49)}`;
    case 'triangle': return `M${xy(size,-size*.44)} L${tip} L${xy(size,size*.44)} Z`;
    case 'arrow': {
      const x=size*Math.cos(Math.PI*.15), y=size*Math.sin(Math.PI*.15);
      return `M${xy(x,-y)} L${tip} L${xy(x,y)}`;
    }
  }
}

export function capInk(cap: LineCap, point: Vec2, angle: number, color: string, width: number, span=100) {
  return {
    d: capPath(cap,point,angle,width,span),
    stroke: color, strokeWidth: cap==='arrow' ? width*1.52 : cap==='dot' ? 0 : width,
    fill: cap==='ring' ? 'var(--paper-bg)' : cap==='triangle'||cap==='dot' ? color : 'none',
    strokeLinecap:'round', strokeLinejoin:'round', pointerEvents:'none',
  } as const;
}

export function lineInk(curve:EdgeCurve, style:Edge['style'], directed:boolean, ai=false,accent?:string) {
  const {start,end,startAngle,endAngle} = curve;
  const width = style.width;
  const span = Math.hypot(end.x-start.x,end.y-start.y);
  const color = ai ? accent??'var(--link-end)' : style.color;
  return {
    width, color, dash: !ai && style.dashed ? '8 6' : undefined,
    tail: capInk(style.startCap ?? 'none',start,startAngle,color,width,span),
    head: capInk(style.endCap ?? (directed?'arrow':'none'),end,endAngle,color,width,span),
  };
}

// 使用世界坐标渐变，水平和竖直路径也能显示。多层低透明度描边只沿线身发光。
export function GlowLine({curve, id, accent, source=false, width=1.8}: {
  curve:EdgeCurve; id:string; accent?:string; source?:boolean; width?:number;
}) {
  const {start,end,path} = curve;
  const gradientId = (source?'source-':'ai-')+id;
  const stroke = 'url(#'+gradientId+')';
  return <>
    <defs>
      <linearGradient id={gradientId} gradientUnits="userSpaceOnUse" x1={start.x} y1={start.y} x2={end.x} y2={end.y}>
        <stop stopColor={accent ?? 'var(--link-start)'}/>
        <stop offset=".5" stopColor={accent ? 'color-mix(in srgb,'+accent+' 65%,white)' : 'var(--link-light)'}/>
        <stop offset="1" stopColor={accent ?? 'var(--link-end)'}/>
      </linearGradient>
    </defs>
    <g fill="none" pointerEvents="none" strokeLinecap="round">
      <path d={path} stroke={stroke} strokeWidth={width+8} opacity=".045" />
      <path d={path} stroke={stroke} strokeWidth={width+4} opacity=".105" />
      <path d={path} stroke={stroke} strokeWidth={width+1.6} opacity=".20" />
      <path d={path} stroke={stroke} strokeWidth={width} data-source-link={source ? id : undefined}
        data-edge-kind={source ? undefined : 'ai'} />
    </g>
  </>;
}

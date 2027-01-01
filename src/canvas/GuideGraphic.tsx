import type {GuideSign} from './logicIconDefs';
import {signGeometry} from './signGeometry';

export function GuideGraphic({sign,rotation=0,width,height}:{sign:GuideSign;rotation?:number;width?:number;height?:number}){
  if(width&&height){
    const {path,solid,stroke,w,h,flip}=signGeometry(sign,width,height,rotation);
    return <svg className="guide-graphic" data-sign={sign.id} viewBox={`0 0 ${width} ${height}`} aria-hidden
      fill={solid?'currentColor':'none'} stroke={solid?'none':'currentColor'}
      strokeWidth={stroke} strokeLinejoin="round" strokeLinecap="round">
      <g transform={`translate(${(width-w)/2} ${(height-h)/2})`}>
        <path d={path} transform={`rotate(${rotation} ${w/2} ${h/2})`+(flip?` translate(${w} 0) scale(-1 1)`:'')}/>
      </g>
    </svg>;
  }
  const solid='solid' in sign;
  return <svg className="guide-graphic" data-sign={sign.id} viewBox="0 0 24 24" aria-hidden
    fill={solid?'currentColor':'none'} stroke={solid?'none':'currentColor'}
    strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
    <path d={sign.path} transform={'rotate('+rotation+' 12 12)'}/>
  </svg>;
}

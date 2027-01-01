import type { LogicIconKind } from '../store/types';

// 菜单使用 24×24 简图，画布、预览和视觉提问共用 signGeometry。glyph 用作纯文本后备。
export const ICON_CHOICES = [
  {id:'forward',label:'指向',glyph:'➜',path:'M2 9h11V4l9 8-9 8v-5H2Z',solid:true},
  {id:'both',label:'双向',glyph:'↔',path:'M1 12l6-6v4h10V6l6 6-6 6v-4H7v4Z',solid:true},
  {id:'turn',label:'转向',glyph:'↱',path:'M3 21v-7a8 8 0 0 1 8-8h3V2l8 6-8 6v-4h-3a4 4 0 0 0-4 4v7Z',solid:true},
  {id:'back',label:'折返',glyph:'↩',path:'M2 9l8-7v5h4c6 0 8 4 8 9v5c-2-5-4-9-10-9h-2v4Z',solid:true},
  {id:'terminal',label:'起止',glyph:'▭',path:'M8 6h8a6 6 0 0 1 0 12H8A6 6 0 0 1 8 6Z'},
  {id:'step',label:'步骤',glyph:'▻',path:'M2 5h14l6 7-6 7H2l5-7Z'},
  {id:'decision',label:'判断',glyph:'◇',path:'M12 3l10 9-10 9-10-9Z'},
  {id:'cycle',label:'循环',glyph:'⟳',path:'M3 10a9 9 0 0 1 16-3l2 3m0-6v6h-6M21 14a9 9 0 0 1-16 3l-2-3m0 6v-6h6'},
  {id:'split',label:'分流',glyph:'⑂',path:'M2 12h4c6 0 4-7 10-7h5m-3-3 3 3-3 3M6 12c6 0 4 7 10 7h5m-3-3 3 3-3 3'},
  {id:'merge',label:'汇合',glyph:'⇉',path:'M2 5h3c5 0 4 7 10 7h7M2 19h3c5 0 4-7 10-7m3-4 4 4-4 4'},
  {id:'exchange',label:'互换',glyph:'⇄',path:'M3 8h18l-5-5M21 16H3l5 5'},
  {id:'overlap',label:'交集',glyph:'∩',path:'M15 12a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0M22 12a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0'},
] as const;
export type GuideSign=typeof ICON_CHOICES[number];
export const signOf=(id?:string)=>id?ICON_CHOICES.find(sign=>sign.id===id):undefined;
export const signSize=48;

const KIND_GLYPH: Record<LogicIconKind, string> = {
  and: '∧',
  or: '∨',
  not: '¬',
  implies: '→',
  iff: '↔',
  causes: '⟹',
  because: '∵',
  custom: '※',
};

export function glyphOf(icon: { kind: LogicIconKind; customGlyph?: string }): string {
  return icon.customGlyph || KIND_GLYPH[icon.kind];
}

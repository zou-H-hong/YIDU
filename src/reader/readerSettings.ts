import type {Mode} from '../blocks/cardPaint';
import {validFont,weights,type ReaderFont} from './readerFonts';


/**
 * 阅读排版设置：分栏/字体/字号/行距/底色。
 * 存 localStorage（阅读偏好，不进画布文件）。
 */

export interface ReaderSettings {
  mode: 'scroll' | 'pages';
  /** 用户手动选择后，拖宽面板也保留栏数 */
  columns: 1 | 2 | 3;
  columnsChosen?: boolean;
  /** 字体 */
  font: ReaderFont;
  weight:number;
  /** 字号 px */
  fontSize: number;
  /** 行距倍数 */
  lineHeight: number;
  /** 底色主题 */
  papers?: Partial<Record<Mode,ReaderSettings['bg']>>;
  bg: 'paper' | 'sepia' | 'gray' | 'night';
}

const KEY = 'text-canvas.reader.settings';

export const BG_STYLES: Record<ReaderSettings['bg'], { bg: string; fg: string; label: string }> = {
  paper: { bg: '#faf7f0', fg: '#2b2620', label: '纸白' },
  sepia: { bg: '#f4e9d4', fg: '#4a3b28', label: '米黄' },
  gray: { bg: '#e8e8e8', fg: '#2b2620', label: '浅灰' },
  night: { bg: '#222927', fg: '#e0e2d8', label: '夜黑' },
};

export const DEFAULT_READER_SETTINGS: ReaderSettings = {
  mode: 'scroll',
  columns: 1,
  font: 'song',
  weight:400,
  fontSize: 18,
  lineHeight: 1.8,
  bg: 'paper',
};

export function loadReaderSettings(): ReaderSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_READER_SETTINGS };
    const saved=JSON.parse(raw) as Partial<ReaderSettings> & {collapsed?:boolean};
    delete saved.collapsed;
    const s={ ...DEFAULT_READER_SETTINGS, ...saved };
    if(s.columns!==2 && s.columns!==3)s.columns=1;
    if(!validFont(s.font))s.font=String(s.font)==='notoSans'?'hei':'song';
    if(!weights(s.font).includes(s.weight))s.weight=400;
    return s;
  } catch {
    return { ...DEFAULT_READER_SETTINGS };
  }
}

export function saveReaderSettings(s: ReaderSettings): void {
  localStorage.setItem(KEY, JSON.stringify(s));
}

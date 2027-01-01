/** 画布和阅读器共用可选字体，默认值与偏好分开。 */
export const FONTS = [
  { value: 'song', label: '思源宋体', stack: 'Reader-song, "Songti SC", SimSun, serif' },
  { value: 'hei', label: '思源黑体', stack: 'Reader-hei, "Microsoft YaHei", "PingFang SC", sans-serif' },
  { value: 'wenkai', label: '霞鹜文楷', stack: 'Reader-wenkai, KaiTi, serif' },
  { value: 'kai', label: '楷体', stack: 'KaiTi, STKaiti, "Kaiti SC", serif' },
  { value: 'brush', label: '软笔', stack: 'RuanBi, KaiTi, serif' },
  { value: 'hand', label: '行楷', stack: 'MaShangXingKai, RuanBi, KaiTi, serif' },
] as const;

export type FontId = typeof FONTS[number]['value'];
export const FONT_STACKS = Object.fromEntries(FONTS.map(f => [f.value, f.stack])) as Record<FontId,string>;

const key = 'text-canvas.font';
export function defaultCanvasFont(): FontId {
  try {
    const saved = localStorage.getItem(key);
    return FONTS.find(f => f.value === saved)?.value ?? 'hei';
  } catch { return 'hei'; }
}
export function saveCanvasFont(font: FontId) {
  try { localStorage.setItem(key, font); return true; }
  catch { return false; }
}

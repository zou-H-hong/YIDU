import { useEffect, useRef } from 'react';

type Area = 'canvas' | 'reader' | 'other';
let area: Area = 'canvas';
const operations = new Set<{ area: Area; priority: number; cancel: () => void | false }>();

// 画布拖动会阻止默认焦点转移，不能只根据 activeElement 判定 Esc 归属。
function activate(event: Event) {
  const el = event.target;
  if (!(el instanceof Element)) return;
  area = el.closest('.reader-panel') ? 'reader'
    : el.closest('.ai-settings, .ai-sidebar') ? 'other' : 'canvas';
}

function escape(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.isComposing || event.defaultPrevented) return;
  if (event.repeat || (event.target instanceof Element && event.target.closest('.kb-panel,.reader-font-dialog,.web-import,.vision-warning,.sent-image-preview'))) return;
  const local = [...operations].reverse().filter(op => op.area === area);
  for (const op of local.sort((a, b) => b.priority - a.priority)) {
    if (op.cancel() === false) continue;
    event.preventDefault();
    event.stopPropagation();
    return;
  }
}

export function useEscape(enabled: boolean, priority: number, cancel: () => void | false, scope: Area = 'canvas') {
  const callback = useRef(cancel);
  useEffect(() => { callback.current = cancel; }, [cancel]);
  useEffect(() => {
    if (!enabled) return;
    const op = { area: scope, priority, cancel: () => callback.current() };
    operations.add(op);
    if (operations.size === 1) {
      window.addEventListener('pointerdown', activate, true);
      window.addEventListener('focusin', activate, true);
      window.addEventListener('keydown', escape, true);
    }
    return () => {
      operations.delete(op);
      if (operations.size === 0) {
        window.removeEventListener('pointerdown', activate, true);
        window.removeEventListener('focusin', activate, true);
        window.removeEventListener('keydown', escape, true);
      }
    };
  }, [enabled, priority, scope]);
}

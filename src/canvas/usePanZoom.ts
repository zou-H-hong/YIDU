import { useCallback, useEffect, useRef, useState } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import { zoomAt, MIN_ZOOM, MAX_ZOOM } from './coords';
import type { Vec2 } from '../store/types';

/**
 * 画布 pan/zoom 手势：
 * - 滚轮：平移（deltaX/deltaY）
 * - Ctrl+滚轮：以光标为锚点缩放
 * - 空格+拖拽 或 中键拖拽：平移
 */
export function usePanZoom(viewportRef: React.RefObject<HTMLDivElement | null>, hand = false) {
  const viewport = useCanvasStore((s) => s.viewport);
  const setViewport = useCanvasStore((s) => s.setViewport);
  const [spaceDown, setSpaceDown] = useState(false);
  const [panning, setPanning] = useState(false);
  const panStart = useRef<{ screen: Vec2; vp: { x: number; y: number } } | null>(null);

  // 空格键状态
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !e.repeat) {
        const t = e.target as HTMLElement;
        // 输入框内不劫持空格
        if (t.closest('.ProseMirror, input, textarea, select, .reader-panel, .ai-sidebar')) return;
        e.preventDefault();
        setSpaceDown(true);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpaceDown(false);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  // 滚轮：平移 / Ctrl 缩放
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if ((e.target as Element).closest('.canvas-dock,.dock-ai')) return;
      const content = (e.target as HTMLElement).closest('.text-content');
      if (content && content.scrollHeight > content.clientHeight && !e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const vp = useCanvasStore.getState().viewport;
      const rect = el.getBoundingClientRect();
      const pt = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      if (e.ctrlKey || e.metaKey) {
        const factor = Math.exp(-e.deltaY * 0.002);
        setViewport(zoomAt(vp, pt, vp.zoom * factor));
      } else {
        setViewport({ ...vp, x: vp.x - e.deltaX, y: vp.y - e.deltaY });
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [viewportRef, setViewport]);

  // 空格/中键拖拽平移
  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (hand || spaceDown || e.button === 1) {
        e.preventDefault();
        (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
        panStart.current = {
          screen: { x: e.clientX, y: e.clientY },
          vp: { x: viewport.x, y: viewport.y },
        };
        setPanning(true);
      }
    },
    [spaceDown, hand, viewport],
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!panStart.current) return;
      const dx = e.clientX - panStart.current.screen.x;
      const dy = e.clientY - panStart.current.screen.y;
      const vp = useCanvasStore.getState().viewport;
      setViewport({ ...vp, x: panStart.current.vp.x + dx, y: panStart.current.vp.y + dy });
    },
    [setViewport],
  );

  const onPointerUp = useCallback(() => {
    panStart.current = null;
    setPanning(false);
  }, []);

  return {
    spaceDown,
    panning,
    panHandlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp },
    zoomIn: () => {
      const el = viewportRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const pt = { x: rect.width / 2, y: rect.height / 2 };
      setViewport(zoomAt(useCanvasStore.getState().viewport, pt, viewport.zoom * 1.2));
    },
    zoomOut: () => {
      const el = viewportRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const pt = { x: rect.width / 2, y: rect.height / 2 };
      setViewport(zoomAt(useCanvasStore.getState().viewport, pt, viewport.zoom / 1.2));
    },
    zoomFit: () => setViewport({ x: 0, y: 0, zoom: 1 }),
  };
}

export { MIN_ZOOM, MAX_ZOOM };

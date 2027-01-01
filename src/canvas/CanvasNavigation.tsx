import {DockIcon} from './DockIcon';
import {usePanelLayout} from '../reader/panelLayout';
import { useEffect, useState } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import { encompass } from '../store/groups';
import { availableArea, centerOf, fitBox, nearestGuide, zoomAt } from './coords';
import { measureMembers } from './groupBounds';

export function area() {
  const css = getComputedStyle(document.documentElement);
  const reader=parseFloat(css.getPropertyValue('--reader-w'))||0;
  const assistant=parseFloat(css.getPropertyValue('--ai-side-w'))||0;
  const {right}=usePanelLayout.getState();
  return availableArea(window.innerWidth, window.innerHeight,
    right?assistant:reader,right?reader:assistant,
    document.querySelector('.top-bar')?.getBoundingClientRect().bottom);
}

export function fitAll() {
  const st = useCanvasStore.getState();
  const boxes = [...measureMembers(true).values()];
  if (st.layers.mine) boxes.push(...st.groups);
  if (boxes.length) st.setViewport(fitBox(area(), encompass(boxes, 12)));
}

function stepZoom(factor?: number) {
  const st = useCanvasStore.getState();
  st.setViewport(zoomAt(st.viewport, centerOf(area()), factor ? st.viewport.zoom * factor : 1));
}

// 只在停止平移后量测，避免在连续滚动期间逐个读取所有元素的位置。
export function NearestGuide() {
  const [guide, show] = useState<ReturnType<typeof nearestGuide>>(null);
  useEffect(() => {
    let timer = 0;
    const refresh = () => {
      show(null);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const st = useCanvasStore.getState();
        const boxes = measureMembers(true);
        // 跨屏的连接线可能只有中央一小段可见，优先用可独立定位的对象判断。
        const freeLines = st.edges.filter(e => e.from.target.type === 'point' && e.to.target.type === 'point');
        const objects = [...st.blocks, ...st.icons, ...freeLines].flatMap(o => boxes.get(o.id) ?? []);
        show(nearestGuide(area(), objects.length ? objects : [...boxes.values()], st.viewport));
      }, 180);
    };
    const stop = useCanvasStore.subscribe((s, prev) => {
      if (s.viewport !== prev.viewport || s.blocks !== prev.blocks || s.edges !== prev.edges ||
          s.icons !== prev.icons || s.layers !== prev.layers) refresh();
    });
    const stopLayout = usePanelLayout.subscribe(refresh);
    const panels = new MutationObserver(refresh);
    panels.observe(document.documentElement, {attributes: true, attributeFilter: ['style']});
    window.addEventListener('resize', refresh);
    refresh();
    return () => {
      stop();
      stopLayout();
      panels.disconnect();
      window.removeEventListener('resize', refresh);
      window.clearTimeout(timer);
    };
  }, []);
  if (!guide) return null;
  return (
    <button className="nearest-guide" title="回到最近的内容" aria-label="回到最近的内容"
      style={{left: guide.x, top: guide.y}}
      onClick={() => useCanvasStore.getState().setViewport(fitBox(area(), guide.target))}>
      <svg width="24" height="24" viewBox="0 0 24 24" style={{transform: `rotate(${guide.angle}rad)`}}>
        <path d="M4 12H20M13 5L20 12L13 19" fill="none" stroke="currentColor"
          strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

export function CanvasNavigation() {
  const vp = useCanvasStore(s => s.viewport);
  return <>
    <button className="tool-btn zoom-step" title="缩小" onClick={() => stepZoom(1 / 1.2)}>−</button>
    <button className="zoom-indicator" title="原地恢复 100%" onClick={() => stepZoom()}>
      {vp.zoom < .01 ? '<1' : Math.round(vp.zoom * 100)}%
    </button>
    <button className="tool-btn zoom-step" title="放大" onClick={() => stepZoom(1.2)}>＋</button>
    <button className="tool-btn" title="全览 · 显示全部可见图层的内容" aria-label="全览" onClick={fitAll}><DockIcon name="overview"/></button>
  </>;
}

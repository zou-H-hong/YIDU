import { useEffect, useState, useSyncExternalStore } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import { anchorRegistry } from './AnchorRegistry';

/**
 * 锚点调试覆盖层：按 D 显示所有 anchor rect 与端点。
 * 验收/排查锚点跟随问题的利器。
 */
export function AnchorDebugOverlay() {
  const [on, setOn] = useState(false);
  const blocks = useCanvasStore((s) => s.blocks);
  useSyncExternalStore(anchorRegistry.subscribe, anchorRegistry.getVersion);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('.ProseMirror, input, textarea')) return;
      if (e.key === 'd' || e.key === 'D') setOn((v) => !v);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  if (!on) return null;

  return (
    <>
      {blocks.map((b) =>
        anchorRegistry.getAnchorsByBlock(b.id).map((a) =>
          a.localRects.map((r, i) => (
            <div
              key={`${a.anchorId}-${i}`}
              className="anchor-debug"
              style={{
                left: b.pos.x + r.x,
                top: b.pos.y + r.y,
                width: r.w,
                height: r.h,
              }}
            />
          )),
        ),
      )}
      <div
        style={{
          position: 'fixed',
          right: 16,
          bottom: 16,
          padding: '4px 10px',
          background: 'rgba(0,150,255,0.12)',
          border: '1px solid rgba(0,150,255,0.6)',
          fontSize: 12,
          color: '#1668a8',
          zIndex: 400,
        }}
      >
        锚点调试层 ON（按 D 关闭）
      </div>
    </>
  );
}

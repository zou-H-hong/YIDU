import { groupNode } from '../store/groups';
import { useCanvasStore } from '../store/canvasStore';
import { useConnectStore } from '../edges/connectStore';
import { BLOCK_SIDES, getBlockPortPoint } from '../edges/edgeGeometry';
import type { BlockSide } from '../edges/edgeGeometry';

interface Props {
  blockId: string;
}

const SIDE_LABELS: Record<BlockSide, string> = {
  top: '上连接点',
  right: '右连接点',
  bottom: '下连接点',
  left: '左连接点',
};

/**
 * 块四边中点磁吸连接桩：
 * - 悬停块、选中块、或处于连线拖拽态时显现
 * - 按住拖出：进入连线模式，锁定起点 side，拖近目标块 4 点自动磁吸
 */
export function BlockPorts({ blockId }: Props) {
  const snapped = useConnectStore((s) => s.snappedPort);
  const mode = useConnectStore((s) => s.mode);
  const free = useConnectStore(s => s.mode === 'free-ready' || s.mode === 'free-draw' || s.reanchor?.freePoint);
  if (free) return null;
  const showAll = mode === 'connect' || mode === 'reanchor';

  const onPortDown = (side: BlockSide) => (e: React.PointerEvent) => {
    if (e.button !== 0 || e.currentTarget.closest('.is-space-down, .is-placing')) return;
    e.stopPropagation();
    e.preventDefault();
    const st=useCanvasStore.getState();
    const group=st.groups.find(g=>g.id===blockId);
    const block=group ? groupNode(group) : st.getBlock(blockId);
    if (!block) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getBlockPortPoint(block, side);
    useConnectStore.getState().startConnect({ type: 'block', blockId, side }, pt);
  };

  return (
    <>
      {BLOCK_SIDES.map((side) => {
        const isSnapped = snapped?.blockId === blockId && snapped?.side === side;
        return (
          <div
            key={side}
            className={`block-port port-${side}${showAll ? ' is-visible' : ''}${isSnapped ? ' is-snapped' : ''}`}
            data-port-block={blockId}
            data-port-side={side}
            title={`${SIDE_LABELS[side]} · 拖到空白处提问，拖到其他块建立关联`}
            onPointerDown={onPortDown(side)}
          />
        );
      })}
    </>
  );
}

import {TextOptions,DrawingOptions} from './TextOptions';
import {GuideGraphic} from './GuideGraphic';
import {GroupAction} from './GroupFrame';
import { useEscape } from '../canvas/escape';
import { useEffect, useRef, useState } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import { useConnectStore, type LinePreset } from '../edges/connectStore';
import { EdgeToolbar } from '../edges/EdgeToolbar';
import { DockIcon } from './DockIcon';
import { ICON_CHOICES,type GuideSign } from './logicIconDefs';
import type { MarkShape } from '../store/types';

export type Placing =
  | { kind: 'text' | 'free' }
  | { kind: 'bookmark' }
  | { kind: 'mark'; shape: MarkShape }
  | { kind: 'icon'; sign:GuideSign };

interface Props {
  island:React.ReactNode;
  association:React.ReactNode;
  cancelQuestion:()=>void;
  hand: boolean;
  onHand: (value: boolean) => void;
  placing: Placing | null;
  onStartPlacing: (p: Placing) => void;
  onCancelPlacing: () => void;
}

/** 主按钮直接使用工具，右侧箭头只展开本组菜单。 */
export function CanvasDock({ island,association,cancelQuestion,hand, onHand, placing, onStartPlacing, onCancelPlacing }: Props) {
  const [pop, setPop] = useState<'none' | 'text' | 'mark' | 'icon'>('none');
  useEscape(pop !== 'none', 30, () => setPop('none'));
  const connect = useConnectStore();
  const dockRef = useRef<HTMLDivElement>(null);

  // 点弹层外关闭
  useEffect(() => {
    if (pop === 'none') return;
    const onDocClick = (e: MouseEvent) => {
      if (!dockRef.current?.contains(e.target as Node)) setPop('none');
    };
    window.addEventListener('pointerdown', onDocClick, true);
    return () => window.removeEventListener('pointerdown', onDocClick, true);
  }, [pop]);



  const startText = (kind: 'text' | 'free') => {
    setPop('none');
    if (placing?.kind === kind) {
      onCancelPlacing();
      return;
    }
    onStartPlacing({ kind });
  };

  const startIcon = (c:GuideSign) => {
    setPop('none');
    onStartPlacing({ kind: 'icon', sign:c });
  };

  const doConnect = (preset: LinePreset = 'curve') => {
    setPop('none');
    if (connect.mode !== 'none') {
      connect.cancel();
      return;
    }
    onCancelPlacing();
    const st = useCanvasStore.getState();
    st.setSelection({ type: 'none' });
    st.setEditingBlock(null);
    connect.startFreeReady(preset);
  };

  const togglePop = (p: 'text' | 'mark' | 'icon') => (e: React.MouseEvent) => {
    cancelQuestion();
    e.stopPropagation();
    onCancelPlacing();
    if (connect.mode !== 'none') connect.cancel();
    setPop(pop === p ? 'none' : p);
  };

  const chooseHand = (value: boolean) => {
    setPop('none');
    onHand(value);
  };
  const bookmark = () => {
    setPop('none');
    if(placing?.kind==='bookmark')onCancelPlacing();
    else onStartPlacing({kind:'bookmark'});
  };
  const mark = (shape: MarkShape) => {
    setPop('none');
    onStartPlacing({ kind: 'mark', shape });
  };
  useEffect(() => {
    const keyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      if ((e.target as Element).closest('input,textarea,select,[contenteditable=true],.reader-panel,.ai-sidebar,.ai-settings')) return;
      if (useCanvasStore.getState().editingBlockId || connect.mode === 'free-draw' || connect.mode === 'reanchor') return;
      const actions: Record<string, () => void> = {
        v: () => chooseHand(false), h: () => chooseHand(true),
        t: () => startText('free'), b: () => startText('text'),
        m: bookmark, l: doConnect, o: () => mark('ellipse'), r: () => mark('rect'),
      };
      const action = actions[e.key.toLowerCase()];
      if (!action) return;
      e.preventDefault();
      action();
    };
    window.addEventListener('keydown', keyDown);
    return () => window.removeEventListener('keydown', keyDown);
  });
  const idle = !placing && connect.mode === 'none';
  const textActive = placing?.kind === 'text' || placing?.kind === 'free';
  const markActive = placing?.kind === 'mark' || connect.mode !== 'none';
  const markOpen = pop === 'mark';
  const drawing = connect.mode === 'free-ready' || connect.mode === 'free-draw';
  const shape = drawing ? connect.pen.shape : undefined;
  const markIcon = placing?.kind === 'mark' ? placing.shape :
    shape === 'horizontal' ? 'horizontal' : shape === 'straight' ? (connect.pen.dashed ? 'dashed' : 'straight') : 'line';
  const markName = { line: '连线', straight: '直线', horizontal: '横线', dashed: '虚线', ellipse: '圆圈', rect: '方框', icon: '符号' }[markIcon];
  return (
    <div className="dock-zone" ref={dockRef}>
    <div className="question-stack" hidden={!!placing||pop!=='none'||connect.mode!=='none'}>
      <div className="selection-actions">{!placing&&<GroupAction/>}{association}</div>
      {island}
    </div>
    <div
      role="group" aria-label="画布工具"
      className="canvas-dock"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onMouseUp={(e) => e.stopPropagation()}
    >
      {placing?.kind === 'mark' ? (
        <div className="dock-notice">拖动圈出范围，按住 Shift 画正{placing.shape === 'ellipse' ? '圆' : '方形'}</div>
      ) : null}
      {!placing && pop === 'none' && (connect.mode === 'none' || connect.mode === 'free-ready') && <EdgeToolbar key={connect.mode} />}

      <button className="dock-btn" aria-pressed={idle && !hand} aria-keyshortcuts="V"
        aria-label="选择" data-tip="选择与框选 · V" onClick={() => chooseHand(false)}>
        <DockIcon name="select" />
      </button>
      <button className="dock-btn" aria-pressed={hand} aria-keyshortcuts="H"
        aria-label="抓手" data-tip="抓手 · H 或按住空格" onClick={() => chooseHand(!hand)}>
        <DockIcon name="hand" />
      </button>
      <div className="dock-pair">
        <button className="dock-btn" aria-pressed={textActive} aria-keyshortcuts="T B"
          aria-label={placing?.kind==='text'?'文字框':'文字'} data-tip={placing?.kind==='text'?'文字框 · B':'文字 · T'} onClick={() => startText(placing?.kind === 'text' ? 'text' : 'free')}>
          <DockIcon name={placing?.kind === 'text' ? 'text' : 'free'} />
        </button>
        <button className="dock-btn dock-caret" data-tip="文字工具 · T / B" aria-label="文字工具"
          aria-expanded={pop === 'text'} onClick={togglePop('text')}><DockIcon name="down" /></button>
        {pop === 'text' && (
          <div className="dock-pop tool-menu" role="group" aria-label="文字选项">
            <TextOptions choose={startText}/>
          </div>
        )}
      </div>
      <div className="dock-pair dock-draw">
        <button className="dock-btn" aria-pressed={markActive} aria-keyshortcuts="L O R"
          aria-label={markName} data-tip={markIcon==='line'?'连线 · L':'退出'+markName}
          onClick={() => placing?.kind === 'mark' ? chooseHand(false) : doConnect()}>
          <DockIcon name={markIcon} />
        </button>
        <button className="dock-btn dock-caret" data-tip="连线与标注" aria-label="连线与标注"
          aria-expanded={markOpen} onClick={togglePop('mark')}><DockIcon name="down" /></button>
        {pop === 'mark' && (
          <div className="dock-pop tool-menu mark-menu" role="group" aria-label="连线与标注选项">
            <DrawingOptions choose={tool=>tool==='curve'||tool==='straight'?doConnect(tool):mark(tool)}/>
          </div>
        )}
      </div>
      <div className="dock-pair">
        <button className="dock-btn" data-tip="导视符号 · 点击或拖放" aria-label="导视符号"
          aria-expanded={pop==='icon'} aria-pressed={placing?.kind==='icon'} onClick={togglePop('icon')}>
          <DockIcon name="icon"/>
        </button>
        {pop === 'icon' && (
          <div className="dock-pop dock-symbols" role="group" aria-label="箭头、流程与关系">
            {ICON_CHOICES.map((c, i) => (
              <button key={c.id} className="dock-pop-cell" title={c.label+' · 拖到画布'} draggable
                onDragStart={e=>{e.dataTransfer.effectAllowed='copy';e.dataTransfer.setData('application/x-canvas-symbol',String(i))}}
                onDragEnd={()=>setPop('none')} onClick={() => startIcon(c)}>
                <GuideGraphic sign={c}/>
                <span className="dock-pop-label">{c.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <button className="dock-btn" aria-label="标记" data-tip="标记位置 · M" aria-keyshortcuts="M"
        aria-pressed={placing?.kind==='bookmark'} onClick={bookmark}>
        <DockIcon name="bookmark" />
      </button>
    </div>
    </div>
  );
}

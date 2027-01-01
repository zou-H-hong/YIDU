import {QuickCanvasMenu,type TextTool} from './TextOptions';
import {GuideGraphic} from './GuideGraphic';
import {ICON_CHOICES,signSize,type GuideSign} from './logicIconDefs';
import {openWeb} from '../reader/WebImport';
import {AiSidebar} from '../ai/AiSidebar';
import {AssociationBar} from '../ai/AssociationBar';
import { BranchPrompt } from '../ai/BranchPrompt';
import { branchDraft, OpenBranch, useDraft, setDraftReply } from '../ai/branch';
import { onAiLayer } from '../store/types';
import { markBounds, markInk } from './CanvasMark';
import { MarkerRail, nextBookmark } from './MarkerRail';
import {useCanvasQuestion} from '../ai/useCanvasQuestion';
import { groupSelection, marqueeSelection, measureMembers, members } from './groupBounds';
import { memberCount, portNodes } from '../store/groups';
import { useEscape } from '../canvas/escape';
import { useEffect, useRef, useState } from 'react';
import { useCanvasStore } from '../store/canvasStore';
import { useConnectStore } from '../edges/connectStore';
import { resolveClickTarget } from '../edges/resolveTarget';
import { findNearestPort, resolveEndpoint, waveNode } from '../edges/edgeGeometry';
import { usePanZoom } from './usePanZoom';
import { useCanvasCommands } from './useCanvasCommands';
import { screenToWorld } from './coords';
import { CanvasDots, CanvasWorld } from './CanvasWorld';
import { CanvasDock } from './CanvasDock';
import type { Placing } from './CanvasDock';
import type { AnchorTarget, Bounds, Selection, Vec2 } from '../store/types';

const MAX_DROP_FILES = 20; // 文件夹批量落块上限（防爆）

interface MarqueeRect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * 画布视口：pan/zoom、框选、新建块跟随鼠标、连线落点、删除。
 */
export function CanvasViewport({onOpenSettings,aiOpen,toggleAi}:{onOpenSettings:()=>void;aiOpen:boolean;toggleAi:()=>void}) {
  const draftReply=useDraft(s=>s.draft);
  useEffect(()=>()=>{setDraftReply(null)},[]);
  const viewportRef = useRef<HTMLDivElement>(null);
  const addTextBlock = useCanvasStore((s) => s.addTextBlock);
  const setSelection = useCanvasStore((s) => s.setSelection);
  const setEditingBlock = useCanvasStore((s) => s.setEditingBlock);
  const isEmpty = useCanvasStore(
    (s) => s.blocks.length === 0 && s.icons.length === 0 && s.edges.length === 0,
  );
  const connect = useConnectStore();
  const linePress = useRef<Vec2 | null>(null);
  const [hand, setHand] = useState(false);
  const { spaceDown, panning, panHandlers } = usePanZoom(viewportRef, hand);
  useEscape(hand, 12, () => setHand(false));

  // 框选
  const [marquee, setMarquee] = useState<MarqueeRect | null>(null);
  const marqueeStart = useRef<{ x: number; y: number } | null>(null);

  // 新建：块/图标跟随鼠标，点击落定
  const [placing, setPlacing] = useState<Placing | null>(null);
  const ghostSize=useCanvasStore(s=>placing?.kind==='icon'?s.viewport.zoom*signSize:0);
  const [ghost, setGhost] = useState<Vec2 | null>(null);
  const markStart = useRef<Vec2 | null>(null);
  const [draft, setDraft] = useState<Bounds | null>(null);
  const cancelPlacement = () => {
    markStart.current = null;
    setDraft(null);
    setGhost(null);
    setPlacing(null);
  };

  const question=useCanvasQuestion(aiOpen,onOpenSettings,()=>{
    cancelPlacement();setHand(false);connect.cancel();setEditingBlock(null);
  });
  const referenceTarget=useRef<Selection>({type:'none'});
  const copyDrag=useCanvasCommands(()=>{cancelPlacement();setHand(false);connect.cancel()});
  const toWorld = (clientX: number, clientY: number): Vec2 => {
    const rect = viewportRef.current!.getBoundingClientRect();
    return screenToWorld(
      { x: clientX - rect.left, y: clientY - rect.top },
      useCanvasStore.getState().viewport,
    );
  };

  const isOnUi = (e: React.MouseEvent | React.PointerEvent) =>
    !!(e.target as HTMLElement).closest(
      '[data-group-id], .group-action, .association-bar, [data-block-id], [data-icon-id], .edge-interactive, .block-toolbar, .selection-toolbar, .top-bar, .canvas-dock,.dock-ai, .ai-sidebar',
    );

  const [quick,setQuick]=useState<{screen:Vec2;world:Vec2}|null>(null);
  // 第一次点空白会清空选择。只在同一次双击的「图解」中取回这批材料。
  const beforePress=useRef<Selection>({type:'none'});
  const diagramSource=useRef<Selection>({type:'none'});
  const handleDoubleClick = (e: React.MouseEvent) => {
    if (e.button!==0||hand||spaceDown||placing||question.picking||isOnUi(e)||connect.mode!=='none')return;
    setQuick({screen:{x:e.clientX,y:e.clientY},world:toWorld(e.clientX,e.clientY)});
  };
  function placeText(kind:TextTool,world:Vec2){
    const st=useCanvasStore.getState();
    if(!st.layers.mine)st.toggleLayer('mine');
    const free=kind==='free';
    const id=addTextBlock({x:world.x-(free?0:16),y:world.y-12},undefined,free);
    setQuick(null);cancelPlacement();
    setEditingBlock(id);
    setSelection({type:'block',blockIds:[id]});
  }
  function placeSign(sign:GuideSign,point:Vec2){
    const st=useCanvasStore.getState();
    if(!st.layers.mine)st.toggleLayer('mine');
    const iconId=st.addIcon({kind:'custom',sign:sign.id,customGlyph:sign.glyph,symbolSize:signSize,
      pos:{x:point.x-signSize/2,y:point.y-signSize/2}});
    setSelection({type:'icon',iconId});
    cancelPlacement();
  }

  // ---- 指针按下：自由连线起笔 / 放置 / 框选 ----
  const handlePointerDown = (e: React.PointerEvent) => {
    panHandlers.onPointerDown(e);
    if (spaceDown || e.button === 1) return;
    if (e.button !== 0) return;

    // 自由贝塞尔连线起笔：任意空白或块边缘按下即开始拉线
    if (connect.mode === 'free-ready') {
      if ((e.target as HTMLElement).closest('.canvas-dock,.dock-ai, .top-bar, .block-toolbar, .selection-toolbar, .ai-sidebar')) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const world = toWorld(e.clientX, e.clientY);
      connect.beginFreeDraw({ type: 'point', pos: world }, world);
      return;
    }
    if (connect.mode !== 'none') return;

    // 放置模式：点击落定新块/图标
    if (placing) {
      e.preventDefault();
      const world = toWorld(e.clientX, e.clientY);
      if (placing.kind === 'mark') {
        markStart.current = world;
        e.currentTarget.setPointerCapture(e.pointerId);
        return;
      }
      if (placing.kind === 'bookmark') {
        const st=useCanvasStore.getState();
        if(!st.layers.mine)st.toggleLayer('mine');
        const iconId=st.addIcon({kind:'custom',bookmark:nextBookmark(st.icons),pos:{x:world.x-17,y:world.y-17}});
        st.setSelection({type:'icon',iconId});
        cancelPlacement();
        return;
      }
      if (placing.kind==='icon')placeSign(placing.sign,world);
      else placeText(placing.kind,world);
      return;
    }

    // 点在 UI 上不框选
    if (isOnUi(e)) return;

    beforePress.current=useCanvasStore.getState().selection;
    // 点空白：退出编辑/清空选择，并开始框选
    // 画布独占框选手势，避免浏览器从上一次拖选残留的选区启动原生拖放。
    e.preventDefault();
    if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) {
      document.activeElement.blur();
    }
    const selected = window.getSelection();
    if (selected?.anchorNode && e.currentTarget.contains(selected.anchorNode)) selected.removeAllRanges();
    setEditingBlock(null);
    setSelection({ type: 'none' });
    marqueeStart.current = { x: e.clientX, y: e.clientY };
    setMarquee({ x1: e.clientX, y1: e.clientY, x2: e.clientX, y2: e.clientY });
    // 指针捕获：拖出窗口也能持续收到 move/up
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  // 松手与悬停共用落点规则。只有松手时才写入文字锚点。
  const destination = (e: React.PointerEvent, preview: boolean) => {
    const world = toWorld(e.clientX, e.clientY);
    const st = useCanvasStore.getState();
    const source = connect.source;
    const excludeBlockId = source && 'blockId' in source ? source.blockId : undefined;
    // 自由绘制和拖动人工线端点都以指针为准，不吸附块或文字。
    if (connect.mode === 'free-draw' || connect.reanchor?.freePoint) {
      const existing = connect.reanchor && st.edges.find(l => l.id === connect.reanchor?.edgeId);
      const shape = existing ? existing.style.shape ?? 'curve' : connect.pen.shape;
      const start = connect.preview!.from;
      const shift = preview ? e.shiftKey : connect.preview?.shift ?? e.shiftKey;
      if (shape === 'horizontal') world.y = start.y;
      if (shape === 'straight' && shift) {
        const angle = Math.round(Math.atan2(world.y-start.y,world.x-start.x)*4/Math.PI)*Math.PI/4;
        const length = Math.hypot(world.x-start.x,world.y-start.y);
        world.x = start.x + Math.cos(angle)*length;
        world.y = start.y + Math.sin(angle)*length;
      }
      const points = shape === 'curve' && shift && source?.type === 'point' ? [waveNode(source.pos,world)]
        : undefined;
      return {world, snap:null, target:{type:'point',pos:world} as AnchorTarget, points};
    }
    const candidates=portNodes(st.blocks.filter(b=>onAiLayer(b)?st.layers.ai:st.layers.mine),
      st.layers.mine ? st.groups : []);
    const hit=document.elementsFromPoint(e.clientX,e.clientY);
    const port=hit.find(el=>el.hasAttribute('data-port-block'));
    const el=hit.find(node=>node.hasAttribute('data-block-id'));
    const block=candidates.find(b=>b.id===el?.getAttribute('data-block-id'));
    const direct=candidates.find(b=>b.id===port?.getAttribute('data-port-block'));
    const chosen=direct ?? (source?.type==='block' ? block : undefined);
    let snap=chosen && chosen.id!==excludeBlockId
      ? findNearestPort(world,[chosen],{snapRadius:Infinity})
      : findNearestPort(world,candidates,{excludeBlockId,snapRadius:26/st.viewport.zoom});
    if(!snap && !block && (source?.type==='block' || connect.reanchor)){
      // 连线期间群组背景不接收鼠标事件，按世界坐标识别空白区域。
      const group=candidates.slice().reverse().find(b=>b.kind==='group' && b.id!==excludeBlockId &&
        world.x>=b.pos.x && world.x<=b.pos.x+b.size.w && world.y>=b.pos.y && world.y<=b.pos.y+b.size.h);
      if(group)snap=findNearestPort(world,[group],{snapRadius:Infinity});
    }
    const origin=preview && source ? resolveEndpoint(source,candidates,null) : null;
    const target: AnchorTarget = snap ? { type: 'block', blockId: snap.blockId, side: snap.side }
      : resolveClickTarget(e.clientX, e.clientY, preview ? origin?.point ?? connect.preview?.from : undefined);
    return {world, snap, target, points:undefined};
  };

  // ---- 移动：框选框 / 幽灵块 / 连线预览 ----
  const handleMouseMove = (e: React.PointerEvent) => {
    panHandlers.onPointerMove(e);
    if (placing?.kind === 'mark') {
      if (markStart.current) setDraft(markBounds(markStart.current, toWorld(e.clientX, e.clientY),
        e.shiftKey, 8 / useCanvasStore.getState().viewport.zoom));
      return;
    }
    if (placing) {
      setGhost({ x: e.clientX, y: e.clientY });
      return;
    }
    if (marqueeStart.current) {
      setMarquee({
        x1: marqueeStart.current.x,
        y1: marqueeStart.current.y,
        x2: e.clientX,
        y2: e.clientY,
      });
    }
    if (connect.mode === 'connect' || connect.mode === 'free-draw' || connect.mode === 'reanchor') {
      const { world, snap, target, points } = destination(e, true);
      connect.setPreview(snap?.point ?? world, target, snap, points, e.shiftKey);
    }
  };

  // ---- 抬起：结算框选 ----
  const handlePointerUp = (e: React.PointerEvent) => {
    panHandlers.onPointerUp();
    if (placing?.kind === 'mark' && markStart.current) {
      const st = useCanvasStore.getState();
      const p = markStart.current;
      const end = toWorld(e.clientX, e.clientY);
      const click = Math.hypot(end.x - p.x, end.y - p.y) * st.viewport.zoom < 4;
      const box = click ? { x: p.x - 40, y: p.y - 24, w: 80, h: 48 }
        : draft ?? markBounds(p, end, e.shiftKey, 8 / st.viewport.zoom);
      const iconId = st.addIcon({ kind: 'custom', pos: { x: box.x, y: box.y },
        mark: { shape: placing.shape, w: box.w, h: box.h, style: markInk } });
      st.setSelection({ type: 'icon', iconId });
      cancelPlacement();
      return;
    }
    if (marqueeStart.current) {
      const start=marqueeStart.current;
      marqueeStart.current=null;
      setMarquee(null);
      if(Math.max(Math.abs(start.x-e.clientX),Math.abs(start.y-e.clientY))<5){
        if(question.picking)question.include(referenceTarget.current);
        return;
      }
      const a=toWorld(Math.min(start.x,e.clientX),Math.min(start.y,e.clientY));
      const b=toWorld(Math.max(start.x,e.clientX),Math.max(start.y,e.clientY));
      const hit=marqueeSelection({...a,w:b.x-a.x,h:b.y-a.y});
      if(question.picking)question.include(hit);
      else setSelection(hit);
    }
  };

  // 只在松手后检查本次操作的对象，允许拖出后再拖回，缩放群组不会更改成员。
  const finishMemberDrag = (e: React.PointerEvent) => {
    const st = useCanvasStore.getState();
    const start = linePress.current;
    const target = (e.target as Element).closest<HTMLElement>('[data-block-id], [data-icon-id], [data-edge-id]');
    if (!st.groups.length || !start || !target || Math.hypot(e.clientX - start.x, e.clientY - start.y) < 3) return;
    const ids = target.dataset.blockId && st.selection.type === 'block' ? st.selection.blockIds
      : [target.dataset.blockId ?? target.dataset.iconId ?? target.dataset.edgeId!];
    requestAnimationFrame(() => {
      const boxes = measureMembers();
      st.releaseOutside(new Map([...boxes].filter(([id]) => ids.includes(id))));
    });
  };

  // 由视口捕获连线手势，避免块的移动、缩放和连线同时生效。
  const captureConnection = (e: React.PointerEvent) => {
    if((e.target as Element).closest('.association-bar'))return;
    if ((hand || spaceDown || e.button === 1) && (e.button === 0 || e.button === 1)
        && !(e.target as Element).closest('.canvas-dock,.dock-ai')) {
      e.stopPropagation();
      panHandlers.onPointerDown(e);
      return;
    }
    if (e.button !== 0 || spaceDown) return;
    if(question.picking){
      const target=e.target as Element;
      if(target.closest('.canvas-dock,.dock-ai,.group-action,.top-bar'))return;
      // 引用模式下由视口捕获本次拖动，避免移动块、群组或触发端口。
      e.preventDefault();e.stopPropagation();
      const block=target.closest<HTMLElement>('[data-block-id]')?.dataset.blockId;
      const group=target.closest<HTMLElement>('[data-group-id]')?.dataset.groupId;
      const icon=target.closest<HTMLElement>('[data-icon-id]')?.dataset.iconId;
      const edge=target.closest<SVGElement>('[data-edge-id]')?.dataset.edgeId;
      referenceTarget.current=block?{type:'block',blockIds:[block]}:icon?{type:'icon',iconId:icon}:
        edge?{type:'edge',edgeId:edge}:group?{type:'group',groupId:group}:{type:'none'};
      linePress.current=null;
      marqueeStart.current={x:e.clientX,y:e.clientY};
      setMarquee({x1:e.clientX,y1:e.clientY,x2:e.clientX,y2:e.clientY});
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    if (placing && !(e.target as Element).closest('.canvas-dock,.dock-ai, .top-bar, .ai-sidebar')) {
      e.stopPropagation();
      handlePointerDown(e);
      return;
    }
    if(copyDrag.start(e))return;
    linePress.current = { x: e.clientX, y: e.clientY };
    if (connect.mode === 'none') return;
    if ((e.target as Element).closest('.canvas-dock,.dock-ai, .block-toolbar, .selection-toolbar')) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    if (connect.mode === 'free-ready') handlePointerDown(e);
  };

  const dropTarget = (e: React.PointerEvent) => {
    if (e.button !== 0 || !connect.preview || panning) return;
    if ((e.target as Element).closest('.canvas-dock,.dock-ai, .block-toolbar, .selection-toolbar')) return;
    e.preventDefault();
    e.stopPropagation();
    const st = useCanvasStore.getState();
    const press = linePress.current;
    if ((connect.mode === 'free-draw' || connect.reanchor || connect.source?.type === 'block') && press &&
        Math.hypot(e.clientX - press.x, e.clientY - press.y) < 4) {
      connect.cancel();
      return;
    }
    const { world, target, points } = destination(e, false);
    if (connect.reanchor) {
      const { edgeId, end } = connect.reanchor;
      st.updateEdge(edgeId, { [end]: { target } });
    } else if (connect.mode==='connect' && connect.source?.type==='block' && target.type==='point') {
      if((press && Math.hypot(e.clientX-press.x,e.clientY-press.y)<10) ||
          document.elementsFromPoint(e.clientX,e.clientY).some(el=>el.closest('.canvas-dock,.dock-ai,.top-bar,.reader-panel,.ai-sidebar,.ai-settings,.marker-rail'))){
        connect.cancel();
        return;
      }
      st.setEditingBlock(null);
      st.setSelection({type:'none'});
      setDraftReply(branchDraft(connect.source,world,st.blocks,st.groups));
    } else if (connect.source) {
      const a = connect.preview.from;
      if (connect.mode !== 'free-draw' || Math.hypot(world.x - a.x, world.y - a.y) * st.viewport.zoom >= 8) {
        const style = connect.mode === 'free-draw' ? connect.pen : undefined;
        const fromPort=connect.mode==='connect'&&connect.source.type==='block';
        if(fromPort&&!st.layers.ai)st.toggleLayer('ai');
        const edgeId = st.addEdge({ kind:fromPort?'ai':'annot', from: { target: connect.source }, to: { target }, points, style,
          directed: !fromPort && (!style || style.endCap === 'arrow' || style.endCap === 'triangle') });
        if (connect.mode === 'free-draw') st.setSelection({ type: 'edge', edgeId });
      }
    }
    connect.finish();
  };

  // ---- 文件/文件夹拖放 ----
  const [dropping, setDropping] = useState(false);

  const dropFiles = (files: Array<{ file: File | Blob; name: string }>, world: Vec2, altKey = false) => {
    const st = useCanvasStore.getState();
    const list = files.slice(0, MAX_DROP_FILES);
    const books:string[]=[];
    const COLS = 4;
    list.forEach((f, i) => {
      const col = i % COLS;
      const row = Math.floor(i / COLS);
      const pos = { x: world.x + col * 260, y: world.y + row * 200 };
      const isBook = /\.(epub|pdf|txt|md|docx)$/i.test(f.name);
      const isText = /\.(txt|md|json|csv|log)$/i.test(f.name) || (f.file as File).type?.startsWith('text/');
      if(!altKey&&/\.html?$/i.test(f.name)&&f.file instanceof File){
        openWeb({file:f.file,pos});
      } else if (altKey && isText && typeof (f.file as Blob).text === 'function') {
        // Alt + 文本文件 = AI 数据源块（切块向量化入库）
        void (f.file as Blob).text().then((t) => st.addAiSource(t, f.name, pos));
      } else if (isBook && !altKey) {
        // .epub/.txt = 书块（双击打开阅读面板）
        books.push(st.addBookBlock(f.file, f.name, pos));
      } else {
        st.addFileAsBlock(f.file, f.name, pos);
      }
    });
    if(books.length===1)question.offerBook(books[0]);
  };

  const collectDropped = async (dt: DataTransfer): Promise<Array<{ file: File | Blob; name: string }>> => {
    const out: Array<{ file: File | Blob; name: string }> = [];
    const items = dt.items ? Array.from(dt.items) : [];
    const entries = items
      .filter((it) => it.kind === 'file')
      .map((it) => (it as DataTransferItem & { webkitGetAsEntry?: () => FileSystemEntry | null }).webkitGetAsEntry?.())
      .filter(Boolean) as FileSystemEntry[];

    if (entries.length > 0) {
      // 文件夹：递归收集一层子文件
      const walk = async (entry: FileSystemEntry, depth: number): Promise<void> => {
        if (out.length >= MAX_DROP_FILES) return;
        if (entry.isFile) {
          const f = await new Promise<File | null>((r) => (entry as FileSystemFileEntry).file(r, () => r(null)));
          if (f) out.push({ file: f, name: f.name });
        } else if (entry.isDirectory && depth < 3) {
          const reader = (entry as FileSystemDirectoryEntry).createReader();
          const children = await new Promise<FileSystemEntry[]>((r) => reader.readEntries(r, () => r([])));
          for (const c of children) await walk(c, depth + 1);
        }
      };
      for (const e of entries) await walk(e, 0);
    } else {
      for (const f of Array.from(dt.files ?? [])) out.push({ file: f, name: f.name });
    }
    return out;
  };

  const handleDragOver = (e: React.DragEvent) => {
    if(e.dataTransfer.types.includes('application/x-canvas-symbol')){
      e.preventDefault();e.dataTransfer.dropEffect='copy';return;
    }
    if (e.dataTransfer?.types?.some(t=>t==='Files'||t==='text/uri-list')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      if (!dropping) setDropping(true);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDropping(false);
    if(e.dataTransfer.types.includes('application/x-canvas-symbol')){
      const item=ICON_CHOICES[Number(e.dataTransfer.getData('application/x-canvas-symbol'))];
      if(!item||(e.target as Element).closest('.dock-zone,.ai-sidebar,.reader-panel,.top-bar'))return;
      placeSign(item,toWorld(e.clientX,e.clientY));return;
    }
    const link=(e.dataTransfer.getData('text/uri-list').split(/\r?\n/).find(l=>/^https?:/i.test(l))||e.dataTransfer.getData('text/plain')).trim();
    if(!e.dataTransfer.files.length&&/^https?:\/\/\S+$/i.test(link)){
      openWeb({url:link,clip:{html:e.dataTransfer.getData('text/html')},pos:toWorld(e.clientX,e.clientY)});return;
    }
    const files = await collectDropped(e.dataTransfer);
    if (!files.length) return;
    dropFiles(files, toWorld(e.clientX, e.clientY), e.altKey);
  };

  // 同一次 Esc 只交给当前区域优先级最高的操作。
  useEscape(true, 0, () => {
    const st = useCanvasStore.getState();
    if (st.editingBlockId) st.setEditingBlock(null);
    else st.setSelection({ type: 'none' });
  });
  useEscape(!!placing, 15, cancelPlacement);
  useEscape(!!marquee, 88, () => { marqueeStart.current = null; setMarquee(null); if(question.picking)question.cancelPick(); });
  useEscape(connect.mode !== 'none', 40, connect.cancel);

  // ---- 删除 ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const inEditor = t.closest('.ProseMirror, input, textarea, select');
      const st = useCanvasStore.getState();

      if (t.closest('.reader-panel, .ai-sidebar, .ai-settings,.dock-ai,.branch-prompt,.association-bar')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'g' && !inEditor && !st.editingBlockId &&
          useConnectStore.getState().mode === 'none') {
        if (e.shiftKey && st.selection.type === 'group') {
          e.preventDefault();
          st.ungroup(st.selection.groupId);
        } else if (!e.shiftKey && st.selection.type === 'block' && memberCount(st.selection) >= 2) {
          e.preventDefault();
          groupSelection();
        }
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && !inEditor && !st.editingBlockId) {
        if (st.selection.type === 'block' && memberCount(st.selection)) {
          e.preventDefault();
          st.deleteItems(members(st.selection));
        } else if (st.selection.type === 'group') {
          e.preventDefault();
          st.ungroup(st.selection.groupId);
        } else if (st.selection.type === 'edge') {
          e.preventDefault();
          st.removeEdge(st.selection.edgeId);
        } else if (st.selection.type === 'icon') {
          e.preventDefault();
          st.removeIcon(st.selection.iconId);
          st.setSelection({ type: 'none' });
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const className = [
    'canvas-viewport',
    question.picking?'is-referencing':'',
    panning ? 'is-panning' : '',
    hand || spaceDown ? 'is-space-down' : '',
    connect.mode !== 'none' ? 'is-connecting' : '',
    placing ? 'is-placing' : '',
    placing?.kind === 'free' ? 'is-writing' : '',
    placing?.kind === 'mark' ? 'is-marking' : '',
    dropping ? 'is-dropping' : '',
  ]
    .filter(Boolean)
    .join(' ');

  // 测试钩子：CDP 模拟 DataTransfer 不可靠，暴露直接落块入口
  useEffect(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__dropFiles = (files: Array<{ name: string; data: string }>, x = 400, y = 300, alt = false) => {
      const list = files.map((f) => ({
        file: new Blob([Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))]),
        name: f.name,
      }));
      dropFiles(list, toWorld(x, y), alt);
    };
    return () => {
      delete w.__dropFiles;
    };
  });

  return <>
    <div
      ref={viewportRef}
      className={className}
      onDoubleClick={handleDoubleClick}
      onClick={e=>{if(e.detail===1&&!isOnUi(e))diagramSource.current=beforePress.current}}
      onPointerUpCapture={finishMemberDrag}
      onPointerDownCapture={captureConnection}
      onPointerDown={handlePointerDown}
      onPointerMove={e=>{if(!copyDrag.move(e))handleMouseMove(e)}}
      onPointerUp={(e) => { if(copyDrag.end(e))return; handlePointerUp(e); dropTarget(e); }}
      onPointerCancel={() => {
        copyDrag.cancel();
        panHandlers.onPointerCancel();
        cancelPlacement();
        marqueeStart.current = null;
        setMarquee(null);
        if(question.picking)question.cancelPick();
        connect.cancel();
      }}
      onDragOver={handleDragOver}
      onDragLeave={() => setDropping(false)}
      onDrop={handleDrop}
    >
      <CanvasDots />
      <OpenBranch.Provider value={setDraftReply}>
        <CanvasWorld preview={placing?.kind === 'mark' && draft ? { shape: placing.shape, box: draft } : undefined} />
      </OpenBranch.Provider>
      {/* 空画布中心提示：有内容即消失 */}
      {isEmpty && (
        <div className="canvas-empty-hint">
          双击空白打开快捷菜单 · Ctrl + 滚轮缩放 · 按住空格拖动
        </div>
      )}
      {/* 框选矩形 */}
      {marquee && (
        <div
          className="marquee-rect"
          style={{
            left: Math.min(marquee.x1, marquee.x2),
            top: Math.min(marquee.y1, marquee.y2),
            width: Math.abs(marquee.x2 - marquee.x1),
            height: Math.abs(marquee.y2 - marquee.y1),
          }}
        />
      )}
      {/* 新建幽灵块（跟随鼠标） */}
      {placing?.kind==='icon'&&ghost&&<div className="guide-ghost" style={{left:ghost.x,top:ghost.y,width:ghostSize,height:ghostSize}}>
        <GuideGraphic sign={placing.sign} width={signSize} height={signSize}/>
      </div>}
      {(placing?.kind === 'text' || placing?.kind === 'bookmark') && ghost && (
        <div className="ghost-block" style={{ left: ghost.x - 16, top: ghost.y - 12 }}>
          {placing.kind === 'bookmark' ? (
            <span>放置标记 · 双击改名</span>
          ) : (
            <span>点击落定 · Esc 取消</span>
          )}
        </div>
      )}
      <CanvasDock island={draftReply?null:question.island} cancelQuestion={question.cancel}
        association={<AssociationBar settings={onOpenSettings} model={question.model} disabled={question.picking||!!draftReply}
          discuss={answer=>{
            if(!question.discuss(answer.id))return false;
            useCanvasStore.setState(s=>({sidebarAnswers:[...s.sidebarAnswers,answer],dirty:true}));
            if(!aiOpen)toggleAi();
            return true;
          }}/>}
        hand={hand}
        onHand={value => {
          question.cancel();
          cancelPlacement();
          connect.cancel();
          setEditingBlock(null);
          setHand(value);
        }}
        placing={placing}
        onStartPlacing={(p) => {
          question.cancel();
          setHand(false);
          connect.cancel();
          setSelection({ type: 'none' });
          setPlacing(p);
          setGhost(null);
        }}
        onCancelPlacing={() => { setHand(false); cancelPlacement(); }}
      />
    </div>
    {quick&&<QuickCanvasMenu point={quick.screen}
      draw={action=>{
        setQuick(null);
        if(action==='diagram'){
          if(draftReply){if(!aiOpen)toggleAi();question.sideDiagram(diagramSource.current)}
          else question.diagram(diagramSource.current);
          return;
        }
        question.cancel();setSelection({type:'none'});
        if(action==='curve'||action==='straight')connect.startFreeReady(action);
        else setPlacing({kind:'mark',shape:action});
      }} close={()=>setQuick(null)} choose={kind=>placeText(kind,quick.world)}/>}
    <AiSidebar open={aiOpen} onClose={toggleAi} onOpenSettings={onOpenSettings} again={question.again}
      forget={question.forget} prepare={question.prepare} busy={question.busy} footer={question.footer}/>
    {draftReply && <BranchPrompt key={draftReply.id} draft={draftReply}
      onClose={()=>setDraftReply(null)} onOpenSettings={onOpenSettings}/>}
    <MarkerRail onJump={() => { cancelPlacement(); setHand(false); connect.cancel(); }} />
  </>;
}

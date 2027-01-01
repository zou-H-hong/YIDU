import { defaultCanvasFont } from '../fonts';
import { bookColor, chooseAccent } from '../reader/documents';
import {documentIndex} from '../reader/libraryIndex';
import { cleanGroups, containsCenter, groupChanges, memberCount, translateEdge } from './groups';
import { create } from 'zustand';
import type {
  Block,
  BlockId,
  CanvasFile,
  CanvasGroup,
  Bounds,
  GroupMembers,
  Edge,
  EdgeId,
  FileBlockData,
  FileIconKind,
  IconId,
  LogicIcon,
  LogicIconKind,
  Selection,
  Viewport,
  Vec2,
} from './types';
import { newId, hashSeed } from '../utils/id';
import { assetStore, iconKindOf, mimeOf } from '../assets/assetStore';
import { SCHEMA_VERSION } from '../storage/schema';

interface CanvasState {
  title: string;
  createdAt: string;
  viewport: Viewport;
  blocks: Block[];
  edges: Edge[];
  hiddenReplies:string[];
  sidebarAnswers: NonNullable<CanvasFile['sidebarAnswers']>;
  groups: CanvasGroup[];
  createGroup: (members: GroupMembers, rect: Bounds) => void;
  ungroup: (id: string) => void;
  moveGroup: (id: string, pos: Vec2) => void;
  resizeGroup: (id: string, rect: Bounds) => void;
  releaseOutside: (boxes: Map<string, Bounds>) => void;
  deleteItems: (items: GroupMembers) => void;
  icons: CanvasFile['icons'];
  annotations: CanvasFile['annotations'];
  selection: Selection;
  /** 两层显隐：我的思考层 / AI 辅助层（localStorage 持久） */
  layers: { mine: boolean; ai: boolean };
  /** 画布操作脏标记（持久化用） */
  dirty: boolean;
  /** 正在编辑的块（双击进入；Esc/点空白退出） */
  editingBlockId: BlockId | null;

  setViewport: (vp: Viewport) => void;
  addTextBlock: (pos: Vec2, doc?: Record<string, unknown>, freeText?: boolean) => BlockId;
  /** 拖入文件落块：图片/视频/文档。返回块 id */
  addFileAsBlock: (file: File | Blob, fileName: string, pos: Vec2) => BlockId;
  /** Alt 拖入文本 → AI 数据源块（切块向量化入库） */
  addAiSource: (text: string, fileName: string, pos: Vec2) => BlockId;
  /** 重建某 AI 数据源的索引 */
  reindexAiSource: (id: BlockId) => Promise<void>;
  /** 拖入 .epub/.txt → 书块 */
  addBookBlock: (file: File | Blob, fileName: string, pos: Vec2, web?:{linkOnly?:boolean;url:string;savedAt:number;missed:number}) => BlockId;
  /** 书内标注 → 画布引文卡（级联落位）；返回引文卡 id */
  addQuoteBlock: (q: {
    quote: string;
    bookBlockId: BlockId;
    annotationId: string;
    source: { bookName: string; chapterTitle?: string; pageLabel?: string };
    note?: string;
  }) => BlockId;
  /** 更新书块（标注/进度） */
  updateBookAnnotations: (bookId: BlockId, annotations: unknown[]) => void;
  updateBlock: (id: BlockId, patch: Partial<Block>) => void;
  discardEmptyText: (id: BlockId) => void;
  removeBlock: (id: BlockId) => void;
  removeBlocks: (ids: BlockId[]) => void;
  /** 放置圈框标注或逻辑符号 */
  addIcon: (icon: { kind: LogicIconKind; customGlyph?: string; sign?:LogicIcon['sign']; symbolSize?:number; mark?: LogicIcon['mark']; bookmark?: LogicIcon['bookmark']; pos: Vec2 }) => IconId;
  updateIcon: (id: IconId, patch: Partial<LogicIcon>) => void;
  removeIcon: (id: IconId) => void;
  setSelection: (sel: Selection) => void;
  toggleLayer: (key: 'mine' | 'ai') => void;
  setEditingBlock: (id: BlockId | null) => void;
  addEdge: (edge: Omit<Edge, 'id' | 'style' | 'annotationIds' | 'kind' | 'points'> & {
    kind?: Edge['kind'];
    points?: Vec2[];
    style?: Partial<Edge['style']>;
  }) => EdgeId;
  /** 批量清理全部 AI 线 */
  removeAiEdges: () => void;
  updateEdge: (id: EdgeId, patch: Partial<Edge>) => void;
  removeEdge: (id: EdgeId) => void;
  getBlock: (id: BlockId) => Block | undefined;
  loadCanvas: (file: CanvasFile) => void;
  toCanvasFile: () => CanvasFile;
  markClean: () => void;
  seedDemo: () => void;
}

const DEFAULT_VIEWPORT: Viewport = { x: 0, y: 0, zoom: 1 };

const LAYERS_KEY = 'text-canvas.layers';

function loadLayers(): { mine: boolean; ai: boolean } {
  try {
    const raw = localStorage.getItem(LAYERS_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<{ mine: boolean; ai: boolean }>;
      return { mine: p.mine !== false, ai: p.ai !== false };
    }
  } catch {
    /* 读档失败用默认 */
  }
  return { mine: true, ai: true };
}

const EMPTY_DOC = {
  type: 'doc',
  content: [{ type: 'paragraph' }],
};

export const useCanvasStore = create<CanvasState>((set, get) => ({
  title: '未命名画布',
  createdAt: new Date().toISOString(),
  viewport: DEFAULT_VIEWPORT,
  blocks: [],
  edges: [],
  hiddenReplies: [],
  sidebarAnswers: [],
  groups: [],
  icons: [],
  annotations: [],
  selection: { type: 'none' },
  layers: loadLayers(),
  dirty: false,
  editingBlockId: null,

  /** 调试/演示用：#demo 哈希时填充示例内容 */
  seedDemo: () => {
    const docA = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '读书笔记 · 第一章' }] },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: '作者认为，' },
            { type: 'text', marks: [{ type: 'bold' }], text: '记忆是思考的残留物' },
            { type: 'text', text: '。理解深度取决于加工层次。' },
          ],
        },
        {
          type: 'bulletList',
          content: [
            { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: '浅层：重复诵读' }] }] },
            { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: '深层：关联与重构' }] }] },
          ],
        },
      ],
    };
    const docB = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: '这解释了为什么' },
            { type: 'text', marks: [{ type: 'italic' }], text: '输出比输入更有效' },
            { type: 'text', text: '——写读书笔记正是深度加工。' },
          ],
        },
      ],
    };
    set({
      blocks: [
        { kind: 'text', id: 'demo-a', pos: { x: 140, y: 140 }, size: { w: 380, h: 'auto' }, doc: docA },
        { kind: 'text', id: 'demo-b', pos: { x: 620, y: 260 }, size: { w: 340, h: 'auto' }, doc: docB },
      ],
      dirty: false,
    });
  },

  setViewport: (vp) => set({ viewport: vp }),

  addTextBlock: (pos, doc, freeText) => {
    const id = newId();
    const block: Block = {
      kind: 'text',
      id,
      pos,
      freeText,
      size: { w: freeText ? 2 : 320, h: 'auto' },
      style: { fontSize: 18, font: defaultCanvasFont() },
      doc: doc ?? EMPTY_DOC,
    };
    set((s) => ({ blocks: [...s.blocks, block], dirty: true }));
    return id;
  },

  addFileAsBlock: (file, fileName, pos) => {
    const id = newId();
    const ext = (fileName.split('.').pop() || '').toLowerCase();
    const mime = (file as File).type || mimeOf(fileName);
    const path = assetStore.makePath(ext);
    assetStore.put(path, file);
    const assetRef = { path, mime };

    let block: Block;
    if (mime.startsWith('image/')) {
      block = { kind: 'image', id, pos, size: { w: 280, h: 'auto' }, assetRef, alt: fileName };
    } else if (mime.startsWith('video/')) {
      block = { kind: 'video', id, pos, size: { w: 320, h: 220 }, assetRef };
    } else {
      const fb: FileBlockData = {
        kind: 'file',
        id,
        pos,
        size: { w: 220, h: 72 },
        assetRef,
        fileName,
        iconKind: iconKindOf(fileName) as FileIconKind,
      };
      block = fb;
    }
    set((s) => ({ blocks: [...s.blocks, block], dirty: true }));
    return id;
  },

  addAiSource: (text, fileName, pos) => {
    const id = newId();
    const block: Block = {
      kind: 'ai-source',
      id,
      pos,
      size: { w: 240, h: 90 },
      fileName,
      chunkCount: 0,
      status: 'indexing',
      rawText: text,
    };
    set((s) => ({ blocks: [...s.blocks, block], dirty: true }));
    void get()
      .reindexAiSource(id)
      .catch(() => {
        /* reindex 内部已置 error */
      });
    return id;
  },

  reindexAiSource: async (id) => {
    const b = get().blocks.find((x) => x.id === id);
    if (!b || b.kind !== 'ai-source') return;
    get().updateBlock(id, { status: 'indexing', errorText: undefined } as Partial<Block>);
    try {
      const { indexSource } = await import('../ai/vectorStore');
      const { currentService,loadSettings }=await import('../ai/services');
      const service=currentService(loadSettings(),'embedding');
      const n = await indexSource(id, b.rawText,service);
      get().updateBlock(id, { status: 'ready', chunkCount: n,indexModel:service?.embedModel??'' } as Partial<Block>);
    } catch (e) {
      get().updateBlock(id, {
        status: 'error',
        errorText: (e as Error).message?.slice(0, 80) ?? '索引失败',
      } as Partial<Block>);
    }
  },

  addBookBlock: (file, fileName, pos, web) => {
    const id = newId();
    const ext = (fileName.split('.').pop() || '').toLowerCase();
    const format = web?'web':ext === 'pdf' || ext === 'epub' || ext === 'docx' || ext === 'md' ? ext : 'txt';
    const path = assetStore.makePath(web?'web.json':ext || 'txt');
    assetStore.put(path, file);
    const mime =
      web?'application/x-canvas-web+json':format === 'pdf' ? 'application/pdf' : format === 'epub'
        ? 'application/epub+zip'
        : format === 'docx'
          ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          : 'text/plain';
    const block: Block = {
      kind: 'book',
      id,
      pos,
      size: { w: 220, h: 100 },
      assetRef: { path, mime },
      fileName,
      format, web,
      accent: chooseAccent(get().blocks.flatMap(b => b.kind === 'book' ? [bookColor(b)] : [])),
      position: '',
      annotations: [],
    };
    set((s) => ({ blocks: [...s.blocks, block], dirty: true }));
    // 本地纯文本索引不调用模型；复杂格式在首次查阅时解析。
    if(format==='txt'||format==='md'){
      void Promise.resolve().then(()=>documentIndex(block).ready).catch(()=>{});
    }
    return id;
  },

  addQuoteBlock: (q) => {
    const id = newId();
    // 在来源右侧由上向下找空位，按已有卡片的实际高度避让。
    const book = get().blocks.find((b) => b.id === q.bookBlockId);
    const base = book ? { x: book.pos.x + book.size.w + 60, y: book.pos.y } : { x: 400, y: 400 };
    const occupied = get().blocks.map(b => {
      const node = document.querySelector<HTMLElement>(`[data-block-id="${b.id}"]`);
      const h = node?.offsetHeight || (typeof b.size.h === 'number' ? b.size.h : 150);
      return { ...b.pos, w: b.size.w, h };
    });
    const height = 64 + 26 * Math.ceil(q.quote.length / 15) + (q.note ? 30 + 21 * Math.ceil(q.note.length / 17) : 0);
    const pos = { ...base };
    for (let column = 0; ; column++) {
      pos.x = base.x + column * 310;
      pos.y = base.y;
      const nearby = occupied.filter(r => r.x < pos.x + 294 && r.x + r.w + 24 > pos.x);
      for (const r of nearby.sort((a, b) => a.y - b.y)) {
        if (r.y >= pos.y + height + 24) break;
        pos.y = Math.max(pos.y, r.y + r.h + 24);
      }
      if (pos.y - base.y < 540) break;
    }
    const block: Block = {
      kind: 'quote',
      id,
      pos,
      size: { w: 270, h: 'auto' },
      quote: q.quote,
      accent: book?.kind === 'book' ? bookColor(book) : undefined,
      bookBlockId: q.bookBlockId,
      annotationId: q.annotationId,
      source: q.source,
      note: q.note,
    };
    set((s) => ({ blocks: [...s.blocks, block], dirty: true }));
    return id;
  },

  updateBookAnnotations: (bookId, annotations) => {
    get().updateBlock(bookId, { annotations } as Partial<Block>);
  },

  updateBlock: (id, patch) =>
    set((s) => ({
      blocks: s.blocks.map((b) => (b.id === id ? ({ ...b, ...patch } as Block) : b)),
      dirty: true,
    })),

  discardEmptyText: id => set(s => {
    const blocks = s.blocks.filter(b => b.id !== id);
    const edges = s.edges.filter(e => [e.from.target, e.to.target].every(t => t.type === 'point' || t.blockId !== id));
    const selection = s.selection.type === 'block' && s.selection.blockIds.includes(id)
      ? { type: 'none' as const } : s.selection;
    return { blocks, selection, ...groupChanges(s,cleanGroups(s.groups, blocks, edges, s.icons),edges), dirty: true };
  }),
  removeBlock: id => get().removeBlocks([id]),
  removeBlocks: blockIds => get().deleteItems({ blockIds, edgeIds: [], iconIds: [] }),
  deleteItems: items => set(s => {
    const removed = new Set(items.blockIds);
    const blocks = s.blocks.filter(b => !removed.has(b.id));
    const edges = s.edges.filter(e => !items.edgeIds.includes(e.id) &&
      [e.from.target, e.to.target].every(t => t.type === 'point' || !removed.has(t.blockId)));
    const icons = s.icons.filter(i => !items.iconIds.includes(i.id));
    const sidebarAnswers=s.sidebarAnswers.map(a=>{
      if(!removed.has(a.id))return a;
      const b=s.blocks.find(b=>b.id===a.id);
      return b?.kind==='text'&&b.generation?{...b,generation:{...b.generation,bookmark:{number:0,label:'侧栏'}}}:a;
    });
    return { blocks, icons, sidebarAnswers, ...groupChanges(s,cleanGroups(s.groups, blocks, edges, icons),edges),
      selection: { type: 'none' }, editingBlockId: null, dirty: true };
  }),

  createGroup: (members, rect) => set(s => {
    if (memberCount(members) < 2) return s;
    const group = { ...members, ...rect, id: newId() };
    const groups = cleanGroups([group, ...s.groups], s.blocks, s.edges, s.icons);
    return { ...groupChanges(s,groups,s.edges), selection: { type: 'group', groupId: group.id }, editingBlockId: null, dirty: true };
  }),
  ungroup: id => set(s => ({
    ...groupChanges(s,s.groups.filter(g => g.id !== id),s.edges), selection: { type: 'none' }, dirty: true,
  })),
  moveGroup: (id, pos) => set(s => {
    const g = s.groups.find(item => item.id === id);
    if (!g) return s;
    const delta = { x: pos.x - g.x, y: pos.y - g.y };
    const move = (p: Vec2) => ({ x: p.x + delta.x, y: p.y + delta.y });
    const blocks = new Set(g.blockIds), icons = new Set(g.iconIds), edges = new Set(g.edgeIds);
    return {
      groups: s.groups.map(item => item === g ? { ...g, ...pos } : item),
      blocks: s.blocks.map(b => blocks.has(b.id) ? { ...b, pos: move(b.pos) } : b),
      icons: s.icons.map(i => icons.has(i.id) && i.attach.type === 'free'
        ? { ...i, attach: { type: 'free', pos: move(i.attach.pos) } } : i),
      edges: s.edges.map(e => e.kind === 'annot' && edges.has(e.id) ? translateEdge(e, delta) : e),
      dirty: true,
    };
  }),
  resizeGroup: (id, rect) => set(s => ({
    groups: s.groups.map(g => g.id === id ? { ...g, ...rect } : g), dirty: true,
  })),
  releaseOutside: boxes => set(s => {
    let changed = false;
    const groups = s.groups.map(g => {
      const keep = (id: string) => {
        const b = boxes.get(id);
        if (!b || containsCenter(g, b)) return true;
        changed = true;
        return false;
      };
      return { ...g, blockIds: g.blockIds.filter(keep), iconIds: g.iconIds.filter(keep), edgeIds: g.edgeIds.filter(keep) };
    });
    return changed ? { ...groupChanges(s,cleanGroups(groups, s.blocks, s.edges, s.icons),s.edges),dirty:true } : s;
  }),

  setSelection: (sel) => set((s) => ({
    selection: sel,
    editingBlockId: sel.type === 'block' && sel.blockIds.length === 1 && sel.blockIds[0] === s.editingBlockId
      ? s.editingBlockId : null,
  })),

  addIcon: (icon) => {
    const id = newId();
    const entry: LogicIcon = {
      id,
      kind: icon.kind,
      attach: { type: 'free', pos: icon.pos },
      customGlyph: icon.customGlyph,
      sign: icon.sign, symbolSize: icon.symbolSize,
      mark: icon.mark,
      bookmark: icon.bookmark,
    };
    set((s) => ({ icons: [...s.icons, entry], dirty: true }));
    return id;
  },

  updateIcon: (id, patch) =>
    set((s) => ({
      icons: s.icons.map((ic) => (ic.id === id ? { ...ic, ...patch } : ic)),
      dirty: true,
    })),

  removeIcon: id => get().deleteItems({ blockIds: [], iconIds: [id], edgeIds: [] }),

  toggleLayer: (key) =>
    set((s) => {
      const layers = { ...s.layers, [key]: !s.layers[key] };
      try {
        localStorage.setItem(LAYERS_KEY, JSON.stringify(layers));
      } catch {
        /* 存储失败不阻塞 */
      }
      return { layers };
    }),

  setEditingBlock: (id) => set({ editingBlockId: id }),

  addEdge: (partial) => {
    const id = newId();
    const edge: Edge = {
      id,
      kind: partial.kind ?? 'annot',
      from: partial.from,
      to: partial.to,
      directed: partial.directed,
      style: {
        color: '#2b2620',
        width: 2,
        sketchSeed: hashSeed(id),
        curvature: 0.25,
        ...partial.style,
      },
      points: partial.points ?? [],
      label: partial.label,
      ai: partial.ai,
      annotationIds: [],
    };
    set((s) => ({ edges: [...s.edges, edge], dirty: true }));
    return id;
  },

  updateEdge: (id, patch) =>
    set((s) => ({
      edges: s.edges.map((e) => (e.id === id ? { ...e, ...patch } : e)),
      dirty: true,
    })),

  removeEdge: id => get().deleteItems({ blockIds: [], iconIds: [], edgeIds: [id] }),

  removeAiEdges: () =>
    set((s) => ({ edges: s.edges.filter((e) => e.kind !== 'ai'), dirty: true })),

  getBlock: (id) => get().blocks.find((b) => b.id === id),

  loadCanvas: (file) => {
    assetStore.clear();
    const sidebarAnswers=Array.isArray(file.sidebarAnswers)?file.sidebarAnswers.filter(b=>b?.kind==='text'&&b.generation):[];
    for(const b of file.blocks){
      if(b.kind==='text'&&b.generation?.fromSidebar&&!file.hiddenReplies?.includes(b.id)&&!sidebarAnswers.some(a=>a.id===b.id))sidebarAnswers.push(b);
    }
    // 旧版四边端口使用默认墨线，保留带手工样式、节点、文字锚点的标注。
    const edges=file.edges.map(e=>e.kind==='annot'&&e.from.target.type==='block'&&e.from.target.side&&
      e.to.target.type==='block'&&!e.points?.length&&!e.label&&!e.style.shape&&!e.style.startCap&&!e.style.endCap&&
      !e.style.dashed&&e.style.color==='#2b2620'&&e.style.width===2&&e.style.curvature===.25
      ?{...e,kind:'ai' as const,directed:false}:e);
    set({
      title: file.meta.title,
      createdAt: file.meta.createdAt ?? new Date().toISOString(),
      viewport: file.viewport,
      sidebarAnswers,
      hiddenReplies: file.hiddenReplies??[],
      groups: cleanGroups(file.groups ?? [], file.blocks, edges, file.icons),
      editingBlockId: null,
      blocks: file.blocks.map(b => b.kind === 'file' && b.iconKind === 'pdf'
        ? { ...b, kind: 'book' as const, format: 'pdf' as const, position: '', annotations: [] }
        : b),
      edges,
      icons: file.icons,
      annotations: file.annotations,
      selection: { type: 'none' },
      dirty: false,
    });
  },

  toCanvasFile: () => {
    const s = get();
    const placed=new Set(s.blocks.map(b=>b.id));
    return {
      version: SCHEMA_VERSION,
      meta: {
        title: s.title,
        createdAt: s.createdAt,
        updatedAt: new Date().toISOString(),
      },
      viewport: s.viewport,
      // 已放置的侧栏回答只在 blocks 中存一份，避免导出旧正文。
      hiddenReplies:s.hiddenReplies.filter(id=>placed.has(id)),
      sidebarAnswers: s.sidebarAnswers.filter(a=>!placed.has(a.id)),
      groups: s.groups,
      blocks: s.blocks,
      edges: s.edges,
      icons: s.icons,
      annotations: s.annotations,
    };
  },

  markClean: () => set({ dirty: false }),
}));

import type { FontId } from '../fonts';
/**
 * 已读·YIDU — 全量数据模型。
 * 所有模块共享的契约，任何改动都要考虑序列化兼容（见 storage/schema.ts）。
 */

export type BlockId = string;
export type AnchorId = string;
export type EdgeId = string;
export type IconId = string;
export type AnnotationId = string;
export type RegionId = string;

export interface Vec2 {
  x: number;
  y: number;
}

export interface Size {
  w: number;
  h: number | 'auto';
}

// ---------- 块 ----------

export interface BlockBase {
  id: BlockId;
  pos: Vec2; // 世界坐标（左上角）
  size: Size;
  style?: {
    fill?: string;
    /** 兼容旧画布。文字块的虚线颜色现在根据底色计算。 */
    stroke?: string;
    roughSeed?: number;
    /** 块级默认字号（px，默认 17） */
    fontSize?: number;
    font?: FontId;
    marginal?:boolean;
    /** 旧文件兼容字段，现由 Shift + 拖角临时联动。 */
    scaleMode?: 'linked' | 'detached';
  };
}

/** ProseMirror 文档 JSON（TipTap 序列化格式），anchor mark 内嵌其中 */
export type ProseMirrorJSON = Record<string, unknown>;

export type KnowledgeKind = 'people'|'concept'|'insight';
export type KnowledgeSource = {
  canvas:string; block:string; title:string; label:string;
  excerpt?:{from:number;to:number;text:string;section?:number};
};
export interface TextBlockData extends BlockBase {
  knowledge?:{kind:KnowledgeKind; sources:KnowledgeSource[]; created:number; ai?:boolean; moved?:boolean};
  /** 沿端点生成的回答，侧栏、画布和定位尺都引用这个块。 */
  generation?: {
    passages?: import('../reader/libraryIndex').Citation[];
    activity?: import('../ai/activity').Activity;
    createdAt?: number;
    fromSidebar?: boolean;
    images?: import('../ai/ChatImages').QuestionImage[];
    diagram?: import('../ai/diagram').Diagram;
    approach?: string;
    prompt: string;
    model: string;
    sources: { id:string; label:string; excerpt?:{from:number;to:number;text:string;section?:number} }[];
    bookmark: { number:number; label:string };
  };
  /** 无边框的自由文字，宽高随内容变化。 */
  freeText?: boolean;
  kind: 'text';
  doc: ProseMirrorJSON;
}

export interface AssetRef {
  path: string; // 相对画布文件："assets/<uuid>.<ext>"
  mime: string;
  w?: number;
  h?: number;
}

/** 图片内归一化区域（0..1），可作连线端点 */
export interface ImageRegion {
  id: RegionId;
  rect: { x: number; y: number; w: number; h: number };
}

export interface ImageBlockData extends BlockBase {
  kind: 'image';
  assetRef: AssetRef;
  alt?: string;
  regions?: ImageRegion[];
}

export interface VideoBlockData extends BlockBase {
  kind: 'video';
  assetRef: AssetRef;
  poster?: AssetRef;
}

export type FileIconKind = 'pdf' | 'doc' | 'sheet' | 'slide' | 'zip' | 'text' | 'other';

/** 通用文档块（PDF/Word/压缩包等，图标 + 文件名，双击下载/预览） */
export interface FileBlockData extends BlockBase {
  kind: 'file';
  assetRef: AssetRef;
  fileName: string;
  iconKind: FileIconKind;
}

/** AI 数据源块：拖入的文档已向量化入库，可作为 AI 连线的目标/来源 */
export interface AiSourceBlockData extends BlockBase {
  kind: 'ai-source';
  fileName: string;
  /** 已入库的片段数 */
  chunkCount: number;
  indexModel?: string;
  status: 'ready' | 'indexing' | 'error';
  errorText?: string;
  /** 原文（重建索引用） */
  rawText: string;
}

// ---------- 书籍阅读 ----------

/** 书内标注的 text-quote 锚定（原文 + 前后文，重排后找回用） */
export interface TextQuoteAnchor {
  exact: string;
  prefix: string;
  suffix: string;
}

/** 划线线型（underline 用） */
export type AnnotationLineStyle = 'solid' | 'wavy' | 'dashed' | 'double';

/** 书内标注（高亮/划线/符号/笔记）——与画布引文卡双向联动 */
export interface BookAnnotation {
  id: AnnotationId;
  type: 'highlight' | 'circle' | 'underline' | 'symbol' | 'note';
  color: string;
  /** 划线线型（type=underline；旧数据缺省 wavy） */
  lineStyle?: AnnotationLineStyle;
  /** 划线线粗 px（type=underline；旧数据缺省 2） */
  thickness?: number;
  /** 特殊标注符号（type=symbol；如 ※ ① 〔注〕） */
  symbol?: string;
  /** 笔记正文（type=note；也可挂在其他标注上） */
  note?: string;
  anchor: TextQuoteAnchor;
  /** 显示用位置（章节/页码近似；精确定位靠 anchor） */
  locator: { chapterTitle?: string; pageLabel?: string; section?: string; start?: number; cfi?: string };
  /** 对应的画布引文卡（双向跳转） */
  quoteBlockId?: BlockId;
}

/** 书籍块：拖入 .epub/.txt/.md/.docx 落书，双击打开侧边阅读面板 */
export interface BookBlockData extends BlockBase {
  kind: 'book';
  assetRef: AssetRef;
  fileName: string;
  format: 'epub' | 'pdf' | 'txt' | 'md' | 'docx' | 'web';
  web?:{linkOnly?:boolean;url:string;savedAt:number;missed:number};
  accent?: string;
  /** 续读位置：文本分段起点、段内比例及全书百分比 / EPUB CFI / PDF 页码 */
  position: string;
  annotations: BookAnnotation[];
}

/** 引文卡：书内划线/高亮即时生成的引文块（可连线、可入 AI 向量库） */
export interface QuoteBlockData extends BlockBase {
  kind: 'quote';
  quote: string;
  bookBlockId: BlockId;
  annotationId: AnnotationId;
  source: { bookName: string; chapterTitle?: string; pageLabel?: string };
  accent?: string;
  /** 随标注记的笔记 */
  note?: string;
}

export type Block =
  | TextBlockData
  | ImageBlockData
  | VideoBlockData
  | FileBlockData
  | AiSourceBlockData
  | BookBlockData
  | QuoteBlockData;

export function onAiLayer(b:Block) {
  return b.kind==='ai-source' || (b.kind==='text' && !!b.generation);
}

// ---------- 锚点（连线端点目标）----------

export type AnchorTarget =
  | { type: 'text'; blockId: BlockId; anchorId: AnchorId }
  // 四边端点的 blockId 可以是普通内容块或群组的唯一 ID。
  | { type: 'block'; blockId: BlockId; side?: 'top' | 'right' | 'bottom' | 'left' | 'auto' }
  | { type: 'point'; pos: Vec2 }
  | { type: 'image-region'; blockId: BlockId; regionId: RegionId };

export interface EdgeEndpoint {
  target: AnchorTarget;
  nudge?: Vec2;
}

/** 运行时量测缓存（不落盘） */
export interface AnchorMeasurement {
  anchorId: AnchorId;
  blockId: BlockId;
  /** 块内局部坐标 rect（跨行选区可能多个） */
  localRects: Array<{ x: number; y: number; w: number; h: number }>;
  startLocal: Vec2;
  endLocal: Vec2;
  version: number;
}

// ---------- 边 ----------

export interface EdgeLabel {
  text: string;
  /** 0..1 沿路径位置 */
  t: number;
  mode: 'midpoint' | 'along-path';
  rotate: boolean;
  color?: string;
}

export type LineCap = 'none' | 'arrow' | 'triangle' | 'dot' | 'ring' | 'bar';
export type LineShape = 'curve' | 'straight' | 'horizontal';

export interface Edge {
  id: EdgeId;
  /** annot=用户手动画的标注线（实线墨）；ai=块端点或模型建立的关联（渐变光线，可带理由） */
  kind: 'annot' | 'ai';
  from: EdgeEndpoint;
  to: EdgeEndpoint;
  directed: boolean; // 'to' 端箭头
  style: {
    color: string;
    width: number;
    dashed?: boolean;
    shape?: LineShape;
    startCap?: LineCap;
    endCap?: LineCap;
    sketchSeed: number;
    curvature: number;
  };
  /** 贝塞尔中途控制点（世界坐标）。空/缺省 = 单段 curvature 弧 */
  points?: Vec2[];
  label?: EdgeLabel;
  /** kind:'ai' 时的生成理由 */
  ai?: { reason: string; score?: number };
  annotationIds: AnnotationId[];
}

// ---------- 逻辑图标 ----------

export type LogicIconKind =
  | 'and'
  | 'or'
  | 'not'
  | 'implies'
  | 'iff'
  | 'causes'
  | 'because'
  | 'custom';

export type MarkShape = 'ellipse' | 'rect';
export interface ShapeMark {
  shape: MarkShape;
  w: number;
  h: number;
  style: { color: string; width: number; dashed?: boolean };
}

export interface LogicIcon {
  /** 圈框标注沿用图标的自由定位、群组和持久化。 */
  mark?: ShapeMark;
  bookmark?: {number:number; label:string};
  id: IconId;
  kind: LogicIconKind;
  attach:
    | { type: 'edge'; edgeId: EdgeId; t: number }
    | { type: 'free'; pos: Vec2 };
  customGlyph?: string;
  symbolSize?: number; // 导视符号的宽度，旧版同时用作高度
  symbolHeight?: number;
  sign?: import('../canvas/logicIconDefs').GuideSign['id'];
  rotation?: number;
}

// ---------- 批注 ----------

export type AnnotationTarget =
  | AnchorTarget
  | { type: 'edge'; edgeId: EdgeId }
  | { type: 'icon'; iconId: IconId };

export interface Annotation {
  id: AnnotationId;
  target: AnnotationTarget;
  body: string;
  color: string;
  resolved: boolean;
  createdAt: string;
}

// ---------- 持久化 ----------

export interface Viewport {
  x: number;
  y: number;
  zoom: number;
}

export interface GroupMembers {
  blockIds: BlockId[];
  edgeIds: EdgeId[];
  iconIds: IconId[];
}

export interface Bounds extends Vec2 { w: number; h: number }
export interface CanvasGroup extends Bounds, GroupMembers {
  id:string; reading?:{key:string; title:string}; knowledge?:KnowledgeKind; name?:string;
}

export interface CanvasFile {
  sidebarAnswers?: TextBlockData[];
  hiddenReplies?: string[];
  groups: CanvasGroup[];
  version: number;
  meta: {
    title: string;
    createdAt: string;
    updatedAt: string;
  };
  viewport: Viewport;
  blocks: Block[];
  edges: Edge[];
  icons: LogicIcon[];
  annotations: Annotation[];
}

// ---------- 选中态 ----------

export type Selection =
  | { type: 'none' }
  | { type: 'block'; blockIds: BlockId[]; fromMarquee?: boolean; edgeIds?: EdgeId[]; iconIds?: IconId[] }
  | { type: 'group'; groupId: string }
  | { type: 'edge'; edgeId: EdgeId }
  | { type: 'icon'; iconId: IconId };

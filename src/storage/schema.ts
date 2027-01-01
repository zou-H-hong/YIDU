import type { CanvasFile } from '../store/types';

export const SCHEMA_VERSION = 4;

interface Migration {
  from: number;
  to: number;
  migrate: (data: Record<string, unknown>) => Record<string, unknown>;
}

/** 迁移表：schema 变更时按顺序补录 */
const migrations: Migration[] = [
  {
    from: 1,
    to: 2,
    migrate: (doc) => {
      // v2：Edge 加 kind（默认 annot）、points（默认空）、ai 理由
      const edges = Array.isArray(doc.edges) ? doc.edges : [];
      doc.edges = edges.map((e) => {
        const edge = e as Record<string, unknown>;
        return { kind: 'annot', points: [], ...edge };
      });
      doc.version = 2;
      return doc;
    },
  },
  {
    from: 2,
    to: 3,
    migrate: (doc) => {
      // v3：新增 book/quote 块；既有块补默认值（annotations 等）
      const blocks = Array.isArray(doc.blocks) ? doc.blocks : [];
      doc.blocks = blocks.map((b) => {
        const block = b as Record<string, unknown>;
        if (block.kind === 'book' && !Array.isArray(block.annotations)) block.annotations = [];
        return block;
      });
      doc.version = 3;
      return doc;
    },
  },
  {
    from: 3, to: 4,
    migrate: doc => ({ ...doc, version: 4, groups: [] }),
  },
];

/**
 * 校验并迁移画布 JSON 到当前版本。
 * version 字段从第一天就有，未来升级不丢数据。
 */
export function migrateCanvas(data: unknown): CanvasFile | null {
  if (!data || typeof data !== 'object') return null;
  let doc = data as Record<string, unknown>;

  let version = typeof doc.version === 'number' ? doc.version : 0;
  // 按当前版本推进迁移链（v1→v2→v3…逐级走）
  for (const m of migrations) {
    if (version === m.from) {
      doc = m.migrate(doc);
      version = m.to;
    }
  }

  if (doc.version !== SCHEMA_VERSION) return null;

  // 基本形状校验
  const f = doc as unknown as CanvasFile;
  if (!Array.isArray(f.blocks) || !Array.isArray(f.edges)) return null;
  if (!f.meta || !f.viewport) return null;
  if (!Array.isArray(f.icons)) f.icons = [];
  if (!Array.isArray(f.annotations)) f.annotations = [];
  if (!Array.isArray(f.groups)) f.groups = [];
  f.groups = f.groups.filter(g => g && typeof g.id === 'string' &&
    [g.x, g.y, g.w, g.h].every(Number.isFinite) && g.w > 0 && g.h > 0 &&
    [g.blockIds, g.edgeIds, g.iconIds].every(Array.isArray));
  return f;
}

/** 生成新的空画布文件 */
export function emptyCanvasFile(title = '未命名画布'): CanvasFile {
  const now = new Date().toISOString();
  return {
    version: SCHEMA_VERSION,
    meta: { title, createdAt: now, updatedAt: now },
    viewport: { x: 0, y: 0, zoom: 1 },
    groups: [],
    blocks: [],
    edges: [],
    icons: [],
    annotations: [],
  };
}

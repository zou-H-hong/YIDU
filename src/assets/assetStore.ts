import { newId } from '../utils/id';

/**
 * 运行时资产注册表：assetPath → Blob。
 * 新增/加载的资源先进这里，本地库按引用路径增量保存。
 * objectURL 懒生成、随注册表生命周期释放。
 */

const blobs = new Map<string, Blob>();
const urls = new Map<string, string>();
let version = 0;
const listeners = new Set<() => void>();

function notify() {
  version++;
  for (const fn of listeners) fn();
}

export const assetStore = {
  /** 生成新资产路径：assets/<uuid>.<ext> */
  makePath(ext: string): string {
    return `assets/${newId()}.${ext || 'bin'}`;
  },

  /** 注册一个资产（新上传或从磁盘读入） */
  put(path: string, blob: Blob): void {
    const old = urls.get(path);
    if (old) URL.revokeObjectURL(old);
    urls.delete(path);
    // 有些拖入或导入的 Blob 没有类型，SVG 需要正确的 MIME 才能显示。
    blobs.set(path, blob.type ? blob : blob.slice(0, blob.size, mimeOf(path)));
    notify();
  },

  get(path: string): Blob | null {
    return blobs.get(path) ?? null;
  },

  has(path: string): boolean {
    return blobs.has(path);
  },

  /** 渲染用 objectURL（懒建） */
  url(path: string): string | null {
    const cached = urls.get(path);
    if (cached) return cached;
    const blob = blobs.get(path);
    if (!blob) return null;
    const u = URL.createObjectURL(blob);
    urls.set(path, u);
    return u;
  },

  /** 加载画布时清空（资源由适配器按需回填） */
  clear(): void {
    for (const u of urls.values()) URL.revokeObjectURL(u);
    urls.clear();
    blobs.clear();
    notify();
  },

  getVersion: () => version,
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};

/** 文件 → 图标类别 */
export function iconKindOf(fileName: string): 'pdf' | 'doc' | 'sheet' | 'slide' | 'zip' | 'text' | 'other' {
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  if (ext === 'pdf') return 'pdf';
  if (['doc', 'docx', 'rtf', 'odt', 'pages'].includes(ext)) return 'doc';
  if (['xls', 'xlsx', 'csv', 'ods', 'numbers'].includes(ext)) return 'sheet';
  if (['ppt', 'pptx', 'odp', 'key'].includes(ext)) return 'slide';
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext)) return 'zip';
  if (['txt', 'md', 'json', 'log', 'xml', 'yaml', 'yml'].includes(ext)) return 'text';
  return 'other';
}

export function mimeOf(fileName: string): string {
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  const map: Record<string, string> = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
    webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp',
    mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', ogg: 'video/ogg',
    pdf: 'application/pdf', txt: 'text/plain', md: 'text/markdown', json: 'application/json',
    zip: 'application/zip',
  };
  return map[ext] ?? 'application/octet-stream';
}

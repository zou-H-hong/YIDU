import type { AnnotationLineStyle, BookAnnotation, BookBlockData } from '../store/types';
import { newId } from '../utils/id';
import { makeAnchor } from './textAnchor';
import { useCanvasStore } from '../store/canvasStore';
import { useReaderStore } from './readerStore';

/** 标注样式附加项（划线线型/线粗、符号、笔记） */
export interface AnnotationStyle {
  lineStyle?: AnnotationLineStyle;
  thickness?: number;
  symbol?: string;
  note?: string;
}

/**
 * 书内标注 → 即时生成画布引文卡（双向联动的核心动作）。
 * 返回标注 id。
 */
export function createAnnotation(
  book: BookBlockData,
  fullText: string,
  range: { start: number; end: number },
  type: BookAnnotation['type'],
  color: string,
  locator: BookAnnotation['locator'],
  style?: AnnotationStyle,
): string {
  const exact = fullText.slice(range.start, range.end).replace(/\s+/g, ' ').trim();
  if (!exact) return '';

  const id = newId();
  const annotation: BookAnnotation = {
    id,
    type,
    color,
    lineStyle: style?.lineStyle,
    thickness: style?.thickness,
    symbol: style?.symbol,
    note: style?.note,
    anchor: makeAnchor(fullText, range.start, range.end),
    locator,
  };

  // 1) 引文卡落到画布（级联定位）
  const quoteBlockId = useCanvasStore.getState().addQuoteBlock({
    quote: exact.length > 120 ? `${exact.slice(0, 120)}…` : exact,
    bookBlockId: book.id,
    annotationId: id,
    source: {
      bookName: book.fileName.replace(/\.(epub|pdf|txt|md|docx)$/i, ''),
      chapterTitle: locator.chapterTitle,
      pageLabel: locator.pageLabel,
    },
    note: style?.note,
  });
  annotation.quoteBlockId = quoteBlockId;

  // 2) 标注记入书块
  const current = useCanvasStore.getState().getBlock(book.id);
  const next = [...(current?.kind === 'book' ? current.annotations : book.annotations), annotation];
  useCanvasStore.getState().updateBookAnnotations(book.id, next);
  useReaderStore.getState().bumpAnnotations();

  // 3) 仅在明确开启自动向量化后发送摘录。
  void (async () => {
    try {
      const { loadSettings,currentService,isConfigured } = await import('../ai/services');
      const config=loadSettings();
      const service=currentService(config,'embedding');
      if(!config.autoQuotes || !isConfigured(service,'embedding'))return;
      const { indexSource } = await import('../ai/vectorStore');
      await indexSource(quoteBlockId, `${exact}\n来源：${book.fileName}`,service);
    } catch {
      /* AI 未配置或失败：引文卡本身不受影响 */
    }
  })();

  return id;
}

/** 删除标注（连带删引文卡） */
export function deleteAnnotation(book: BookBlockData, annotationId: string): void {
  const ann = book.annotations.find((a) => a.id === annotationId);
  const st = useCanvasStore.getState();
  if (ann?.quoteBlockId) st.removeBlock(ann.quoteBlockId);
  st.updateBookAnnotations(
    book.id,
    book.annotations.filter((a) => a.id !== annotationId),
  );
  useReaderStore.getState().bumpAnnotations();
}

/** TXT 估算页码标签：按 1800 字/页折算 */
export function txtPageLabel(fullText: string, charOffset: number): string {
  const page = Math.max(1, Math.floor(charOffset / 1800) + 1);
  const total = Math.max(1, Math.ceil(fullText.length / 1800));
  return `~第${page}页 · ${Math.round((charOffset / Math.max(1, fullText.length)) * 100)}%（全${total}页）`;
}

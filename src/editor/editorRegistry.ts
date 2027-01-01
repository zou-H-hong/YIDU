import type { Editor } from '@tiptap/core';

/**
 * blockId → TipTap Editor 实例注册表。
 * 供锚点量测（找 DOM）、连线交互（在目标块内创建 anchor mark）使用。
 */
const editors = new Map<string, Editor>();

export function registerEditor(blockId: string, editor: Editor) {
  editors.set(blockId, editor);
}

export function unregisterEditor(blockId: string) {
  editors.delete(blockId);
}

export function getEditor(blockId: string): Editor | undefined {
  return editors.get(blockId);
}

export function getEditorDom(blockId: string): HTMLElement | undefined {
  return editors.get(blockId)?.view.dom as HTMLElement | undefined;
}

export function getAllEditors(): Array<{ blockId: string; editor: Editor }> {
  return [...editors.entries()].map(([blockId, editor]) => ({ blockId, editor }));
}

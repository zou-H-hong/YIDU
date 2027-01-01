import {AskOutline} from './askOutline';
import { Editor, type Extensions } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Placeholder } from '@tiptap/extensions';
import Underline from '@tiptap/extension-underline';
import { TextStyle, FontSize } from '@tiptap/extension-text-style';
import Color from '@tiptap/extension-color';
import Highlight from '@tiptap/extension-highlight';
import { AnchorMark } from './extensions/AnchorMark';
import { DecorationMark } from './extensions/DecorationMark';

/** 所有编辑器共享的扩展列表（TextBlock 的 useEditor 也用它） */
export function baseExtensions(): Extensions {
  return [
    StarterKit.configure({ heading: { levels: [1, 2, 3] }, underline: false }),
    Placeholder.configure({ placeholder: '写点什么…' }),
    Underline,
    TextStyle,
    FontSize,
    Color,
    Highlight.extend({
      renderHTML({mark,HTMLAttributes}){
        const color=mark.attrs.color;
        const ink=typeof color==='string' && CSS.supports('color',color)?color:'#f3ddad';
        return ['mark',{...HTMLAttributes,style:'--hl:'+ink},0];
      },
    }).configure({ multicolor: true }),
    AnchorMark, AskOutline,
    DecorationMark,
  ];
}

export function createEditor(doc: Record<string, unknown>, onUpdate: (json: Record<string, unknown>) => void) {
  return new Editor({
    extensions: baseExtensions(),
    content: doc,
    onUpdate: ({ editor }) => onUpdate(editor.getJSON()),
  });
}

import { generateText } from '@tiptap/core';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import StarterKit from '@tiptap/starter-kit';
import type { RichTextDocument } from './document';

export function createRichTextStarterKit() {
  return StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    underline: false,
    link: {
      autolink: true,
      openOnClick: false,
      protocols: ['http', 'https', 'mailto'],
    },
  });
}

export function createRichTextExtensions() {
  return [
    createRichTextStarterKit(),
    TaskList,
    TaskItem.configure({ nested: true }),
  ];
}

export function richTextDocumentToPlainText(
  document: RichTextDocument
): string {
  return generateText(document, createRichTextExtensions());
}

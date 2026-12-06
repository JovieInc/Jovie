import { generateText } from '@tiptap/core';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import StarterKit from '@tiptap/starter-kit';
import type { RichTextDocument } from './document';
import { EntityMention } from './mention-node';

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

export function createRichTextExtensions(mention = EntityMention) {
  return [createRichTextStarterKit(), TaskList, TaskItem, mention];
}

export function richTextDocumentToPlainText(
  document: RichTextDocument
): string {
  return generateText(document, createRichTextExtensions());
}

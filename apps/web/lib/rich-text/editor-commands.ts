import type { Editor } from '@tiptap/core';
import { richTextDocumentSchema } from './document';

const MAX_MARKDOWN_PASTE_LENGTH = 250_000;

export const blockOptions = [
  {
    label: 'Heading 1',
    apply: (editor: Editor) =>
      blockChain(editor).setHeading({ level: 1 }).run(),
  },
  {
    label: 'Heading 2',
    apply: (editor: Editor) =>
      blockChain(editor).setHeading({ level: 2 }).run(),
  },
  {
    label: 'Heading 3',
    apply: (editor: Editor) =>
      blockChain(editor).setHeading({ level: 3 }).run(),
  },
  {
    label: 'Bulleted List',
    apply: (editor: Editor) => blockChain(editor).toggleBulletList().run(),
  },
  {
    label: 'Numbered List',
    apply: (editor: Editor) => blockChain(editor).toggleOrderedList().run(),
  },
  {
    label: 'Checklist',
    apply: (editor: Editor) => blockChain(editor).toggleTaskList().run(),
  },
  {
    label: 'Quote',
    apply: (editor: Editor) => blockChain(editor).toggleBlockquote().run(),
  },
  {
    label: 'Divider',
    apply: (editor: Editor) => blockChain(editor).setHorizontalRule().run(),
  },
];

function blockChain(editor: Editor) {
  const { from } = editor.state.selection;
  return editor
    .chain()
    .focus()
    .deleteRange({ from: from - 1, to: from });
}

export function getSlashPosition(editor: Pick<Editor, 'state'>) {
  const { empty, $from } = editor.state.selection;
  return empty &&
    $from.depth === 1 &&
    $from.parent.type.name === 'paragraph' &&
    $from.parentOffset === 1 &&
    $from.parent.textContent === '/'
    ? $from.pos
    : null;
}

export function pasteMarkdown(editor: Editor, event: ClipboardEvent) {
  if (!editor.markdown || editor.isActive('codeBlock')) return false;
  const clipboard = event.clipboardData;
  if (clipboard?.getData('text/html').includes('data-pm-slice')) return false;

  const text = clipboard?.getData('text/plain');
  if (
    !text ||
    text.length > MAX_MARKDOWN_PASTE_LENGTH ||
    !hasMarkdownSyntax(text)
  )
    return false;

  const markdown = text
    .replace(/^ {0,3}(?=\[[ xX]?\][ \t])/gm, '$&- ')
    .replace(/^( {0,3}- \[)(?=\][ \t])/gm, '$1 ');
  const parsed = editor.markdown.parse(markdown);
  if (
    !richTextDocumentSchema.safeParse(parsed).success ||
    !parsed.content?.length
  )
    return false;

  return editor.commands.insertContent(parsed.content);
}

function hasMarkdownSyntax(text: string) {
  return (
    /^(?: {0,3})(?:#{1,3}\s|[-*+]\s|\d+\.\s|\[[ xX]?\]\s|>\s|---\s*$)/m.test(
      text
    ) || /\*\*[^*\n]+\*\*/.test(text)
  );
}

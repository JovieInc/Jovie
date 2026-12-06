import type { Editor } from '@tiptap/core';

export const editorBlocks = [
  {
    label: 'Heading 1',
    apply: (chain: ReturnType<Editor['chain']>) =>
      chain.setHeading({ level: 1 }),
  },
  {
    label: 'Heading 2',
    apply: (chain: ReturnType<Editor['chain']>) =>
      chain.setHeading({ level: 2 }),
  },
  {
    label: 'Heading 3',
    apply: (chain: ReturnType<Editor['chain']>) =>
      chain.setHeading({ level: 3 }),
  },
  {
    label: 'Bulleted List',
    apply: (chain: ReturnType<Editor['chain']>) => chain.toggleBulletList(),
  },
  {
    label: 'Numbered List',
    apply: (chain: ReturnType<Editor['chain']>) => chain.toggleOrderedList(),
  },
  {
    label: 'Checklist',
    apply: (chain: ReturnType<Editor['chain']>) => chain.toggleTaskList(),
  },
  {
    label: 'Quote',
    apply: (chain: ReturnType<Editor['chain']>) => chain.toggleBlockquote(),
  },
  {
    label: 'Divider',
    apply: (chain: ReturnType<Editor['chain']>) => chain.setHorizontalRule(),
  },
];

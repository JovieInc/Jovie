import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { DocumentEditorHeader } from './DocumentEditorHeader';

const meta = {
  title: 'Library/DocumentEditorHeader',
  component: DocumentEditorHeader,
  args: {
    document: { id: 'doc-1', currentRevision: 1 },
    kind: 'script',
    title: 'Deep End launch film',
    metaText: '~1:00 spoken · 150 words · 3 scenes',
    onTitleChange: fn(),
  },
} satisfies Meta<typeof DocumentEditorHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Script: Story = {};

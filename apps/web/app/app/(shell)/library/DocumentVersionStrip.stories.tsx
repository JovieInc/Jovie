import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { DocumentVersionStrip } from './DocumentVersionStrip';

const meta = {
  title: 'Library/DocumentVersionStrip',
  component: DocumentVersionStrip,
  args: { documentId: 'doc-1', currentRevision: 1 },
} satisfies Meta<typeof DocumentVersionStrip>;

export default meta;
type Story = StoryObj<typeof meta>;

// A first revision has no history, so the strip renders nothing.
export const FirstRevision: Story = {};

import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { emptyRichTextDocument } from '@/lib/rich-text/document';
import { LazyRichTextEditor } from './RichTextEditor.lazy';

const meta = {
  title: 'Organisms/LazyRichTextEditor',
  component: LazyRichTextEditor,
  parameters: { layout: 'padded' },
  args: {
    content: emptyRichTextDocument,
    ariaLabel: 'Task Description',
    placeholder: 'Describe the task…',
    onChange: fn(),
  },
  decorators: [
    Story => (
      <div className='mx-auto w-full max-w-3xl'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof LazyRichTextEditor>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The editor once its code has arrived. */
export const Loaded: Story = {};

/** The space held for the editor sets its height before the code arrives. */
export const TallDocument: Story = { args: { minHeight: '32rem' } };

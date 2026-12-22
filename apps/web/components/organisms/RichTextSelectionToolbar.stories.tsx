import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { EditorContent, useEditor } from '@tiptap/react';
import { userEvent, within } from 'storybook/test';
import { createRichTextExtensions } from '@/lib/rich-text/extensions';
import { SelectionToolbar } from './RichTextSelectionToolbar';

function SelectedText({
  askJovie,
  text,
}: Readonly<{ askJovie: boolean; text: string }>) {
  const editor = useEditor({
    extensions: createRichTextExtensions(),
    content: `<p>${text}</p>`,
    immediatelyRender: false,
    editorProps: { attributes: { 'aria-label': 'Script Body' } },
    onCreate: ({ editor: created }) =>
      created.commands.setTextSelection({ from: 9, to: 19 }),
  });
  return (
    <div className='mx-auto w-full max-w-xl rounded-lg border border-subtle bg-surface-1 px-4 py-16'>
      <EditorContent editor={editor} />
      {editor ? (
        <SelectionToolbar
          editor={editor}
          onAskJovie={askJovie ? () => {} : undefined}
        />
      ) : null}
    </div>
  );
}

const meta = {
  title: 'Organisms/RichTextSelectionToolbar',
  component: SelectedText,
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
  args: {
    askJovie: true,
    text: 'Open on the moment the room changes, then explain why.',
  },
} satisfies Meta<typeof SelectedText>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithAskJovie: Story = {};

export const FormattingOnly: Story = { args: { askJovie: false } };

export const ErrorLinkRejected: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Link' }));
    await userEvent.type(canvas.getByLabelText('Link URL'), 'ftp://jov.ie');
    await userEvent.click(canvas.getByRole('button', { name: 'Apply' }));
    await canvas.findByRole('alert');
  },
};

export const LongContent: Story = {
  args: {
    text: Array.from(
      { length: 12 },
      () => 'Open on the moment the room changes, then explain why it matters.'
    ).join(' '),
  },
};

export const RtlOverflow: Story = {
  args: {
    text: 'ابدأ باللحظة التي يتغير فيها جو الغرفة، ثم اشرح السبب وراء ذلك.',
  },
  decorators: [
    Story => (
      <div dir='rtl' lang='ar' className='mx-auto w-full max-w-xs'>
        <Story />
      </div>
    ),
  ],
};

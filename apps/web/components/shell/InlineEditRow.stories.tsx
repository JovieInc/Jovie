import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { InlineEditRow } from './InlineEditRow';

const meta = {
  title: 'Shell/InlineEditRow',
  component: InlineEditRow,
  decorators: [
    Story => (
      <div className='w-72'>
        <Story />
      </div>
    ),
  ],
  args: {
    label: 'BPM',
    value: '124',
    valueTone: 'tabular',
    sourceLabel: 'Measured',
    onCommit: () => undefined,
  },
} satisfies Meta<typeof InlineEditRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Editing: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByTitle('Measured'));
    await expect(
      canvas.getByRole('textbox', { name: 'Edit BPM' })
    ).toHaveFocus();
  },
};

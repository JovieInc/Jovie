import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { TaskDateDialog } from './TaskDateDialog';

const meta = {
  title: 'Features/Dashboard/Actions/TaskDateDialog',
  component: TaskDateDialog,
  args: { dueAt: null, onSave: fn(), onClose: fn() },
  parameters: { layout: 'centered' },
} satisfies Meta<typeof TaskDateDialog>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const WithDate: Story = { args: { dueAt: new Date(2030, 4, 7) } };

export const LongContent: Story = {
  args: { dueAt: new Date(9999, 11, 31) },
  globals: { locale: 'de' },
};
export const RtlOverflow: Story = {
  args: WithDate.args,
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};

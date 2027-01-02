import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { InboxViews } from './InboxViews';

const meta = {
  title: 'Features/Admin/InboxViews',
  component: InboxViews,
  parameters: { layout: 'padded', nextjs: { appDirectory: true } },
} satisfies Meta<typeof InboxViews>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Decisions: Story = { args: { value: 'decisions' } };
export const Design: Story = { args: { value: 'design' } };

/** Right-to-left: the views read from the other side. */
export const RtlDocument: Story = {
  args: { value: 'decisions' },
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};

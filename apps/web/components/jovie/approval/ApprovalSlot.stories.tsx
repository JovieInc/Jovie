import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ApprovalSlot } from './ApprovalSlot';
import { longContent, rtl } from './fixtures/reviews';
export default { component: ApprovalSlot } satisfies Meta<typeof ApprovalSlot>;
type Story = StoryObj<typeof ApprovalSlot>;
export const Empty: Story = { args: { children: 'Ask Jovie anything' } };
export const Loading: Story = {
  args: { children: <span role='status'>Loading requests</span> },
};
export const Offline: Story = {
  args: { disabled: true, children: 'Reconnect to ask Jovie' },
};
export const LongContent: Story = { args: { children: longContent } };
export const RtlOverflow: Story = { ...LongContent, decorators: [rtl] };

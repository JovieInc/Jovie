import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ApprovalSlot } from './ApprovalSlot';
import { longContent, rtl } from './fixtures/reviews';
export default { component: ApprovalSlot } satisfies Meta<typeof ApprovalSlot>;
export const Empty: StoryObj<typeof ApprovalSlot> = {
  args: { children: 'Ask Jovie anything' },
};
export const Loading: StoryObj<typeof ApprovalSlot> = {
  args: { children: <span role='status'>Loading requests</span> },
};
export const Offline: StoryObj<typeof ApprovalSlot> = {
  args: { disabled: true, children: 'Reconnect to ask Jovie' },
};
export const LongContent: StoryObj<typeof ApprovalSlot> = {
  args: { children: longContent },
};
export const RtlOverflow: StoryObj<typeof ApprovalSlot> = {
  ...LongContent,
  decorators: [rtl],
};

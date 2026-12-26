import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ApprovalSlot } from './ApprovalSlot';
export default { component: ApprovalSlot } satisfies Meta<typeof ApprovalSlot>;
export const Empty: StoryObj<typeof ApprovalSlot> = {
  args: { children: 'Ask Jovie anything' },
};

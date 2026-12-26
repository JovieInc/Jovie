import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ApprovalMotion } from './ApprovalMotion';
export default { component: ApprovalMotion } satisfies Meta<
  typeof ApprovalMotion
>;
export const Handoff: StoryObj<typeof ApprovalMotion> = {
  args: {
    active: true,
    children: 'Approve North Window',
    composer: 'Ask Jovie anything',
  },
};

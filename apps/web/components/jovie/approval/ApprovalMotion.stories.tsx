import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ApprovalMotion } from './ApprovalMotion';
import { longContent, rtl } from './fixtures/reviews';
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
export const LongContent: StoryObj<typeof ApprovalMotion> = {
  args: { ...Handoff.args, children: longContent },
};
export const RtlOverflow: StoryObj<typeof ApprovalMotion> = {
  ...LongContent,
  decorators: [rtl],
};
export const Empty: StoryObj<typeof ApprovalMotion> = {
  args: { active: false, composer: 'Ask Jovie anything' },
};

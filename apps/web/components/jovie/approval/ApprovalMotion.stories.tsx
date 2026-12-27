import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ApprovalMotion } from './ApprovalMotion';
import { longContent, rtl } from './fixtures/reviews';
export default { component: ApprovalMotion } satisfies Meta<
  typeof ApprovalMotion
>;
type Story = StoryObj<typeof ApprovalMotion>;
export const Handoff: Story = {
  args: {
    active: true,
    children: 'Approve North Window',
    composer: 'Ask Jovie anything',
  },
};
export const LongContent: Story = {
  args: { ...Handoff.args, children: longContent },
};
export const RtlOverflow: Story = { ...LongContent, decorators: [rtl] };
export const Empty: Story = {
  args: { active: false, composer: 'Ask Jovie anything' },
};

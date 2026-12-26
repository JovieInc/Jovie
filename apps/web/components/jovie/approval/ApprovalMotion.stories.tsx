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
export const LongContent: StoryObj<typeof ApprovalMotion> = {
  args: {
    ...Handoff.args,
    children: (
      <div className='truncate'>
        {'North Window live at Riverside '.repeat(8)}
      </div>
    ),
  },
};
export const RtlOverflow: StoryObj<typeof ApprovalMotion> = {
  ...LongContent,
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};

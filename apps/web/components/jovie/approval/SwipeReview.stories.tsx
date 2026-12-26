import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { ApprovalBar } from './ApprovalBar';
import { SwipeReview } from './SwipeReview';

export default {
  component: SwipeReview,
  parameters: { viewport: { defaultViewport: 'mobile1' } },
} satisfies Meta<typeof SwipeReview>;
const item = {
  kind: 'task',
  id: '1',
  version: 1,
  name: 'Review North Window',
  detail: 'Your draft is ready',
} as const;
export const Review: StoryObj<typeof SwipeReview> = {
  args: { item, disabled: false, children: item.name, onDecision: fn() },
  render: ({ item: review, onDecision }) => (
    <ApprovalBar
      items={[review]}
      onDecision={async (_, choice) => onDecision(choice)}
    >
      Ask Jovie anything
    </ApprovalBar>
  ),
};

type Scenario = StoryObj<typeof SwipeReview>;
export const Loading: Scenario = {
  args: { ...Review.args, disabled: true, children: 'Saving decision' },
};
export const LongContent: Scenario = {
  ...Review,
  args: {
    ...Review.args,
    item: { ...item, name: 'North Window live at Riverside '.repeat(6) },
  },
};
export const Offline: Scenario = {
  ...Review,
  args: {
    ...Review.args,
    onDecision: () => {
      throw new Error('Offline');
    },
  },
};
export const PermissionDenied: Scenario = {
  args: {
    ...Review.args,
    disabled: true,
    children: 'Only the owner can approve',
  },
};
export const RtlOverflow: Scenario = {
  ...LongContent,
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};

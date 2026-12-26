import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { ApprovalBar } from './ApprovalBar';
import type { Approval,Decision } from './approval';

const first: Approval = {
  kind: 'task',
  id: '1',
  version: 1,
  name: 'Approve the North Window link',
  detail: 'Your link for January 15 is ready',
  deadline: 1,
};
const show = {
  ...first,
  id: '2',
  name: 'Riverside at dusk',
  deadline: 2,
  show: true,
};
export default {
  component: ApprovalBar,
  args: {
    children: 'Ask Jovie anything',
    items: [first],
    onDecision: fn(async (item: Approval, choice: Decision, reason: string) => { void [item, choice, reason]; }),
  },
} satisfies Meta<typeof ApprovalBar>;
type Story = StoryObj<typeof ApprovalBar>;
export const Single: Story = {};
export const Several: Story = { args: { items: [show, first] } };
export const LongTitle: Story = {
  args: {
    items: [
      {
        ...first,
        name: 'Approve the North Window link for the spring acoustic tour and the extended live edition recorded in January',
      },
    ],
  },
};
export const Concert: Story = { args: { items: [show] } };
export const Retry: Story = {
  args: {
    onDecision: async () => {
      throw new Error('Offline');
    },
  },
};
export const Pending: Story = {
  args: { onDecision: () => new Promise<void>(() => {}) },
};

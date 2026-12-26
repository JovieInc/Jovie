import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';
import { ApprovalBar } from './ApprovalBar';
import type { Approval } from './approval';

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
    onDecision: fn(async () => {}),
  },
} satisfies Meta<typeof ApprovalBar>;
type Story = StoryObj<typeof ApprovalBar>;
export const Single: Story = {};
export const Several: Story = {
  args: { items: [show, first] },
  render: function Queue(args) {
    const [items, setItems] = useState(args.items);
    return (
      <ApprovalBar
        {...args}
        items={items}
        onDecision={async (item, choice, reason) => {
          await args.onDecision(item, choice, reason);
          setItems(rows => rows.filter(row => row.id !== item.id));
        }}
      />
    );
  },
};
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
export const OfflineRetry: Story = {
  args: {
    onDecision: async () => {
      throw new Error('Offline');
    },
  },
};
export const Pending: Story = {
  args: { onDecision: () => new Promise<void>(() => {}) },
};
export const Empty: Story = { args: { items: [] } };
export const ErrorSaving: Story = {
  args: {
    onDecision: async () => {
      throw new Error('Save failed');
    },
  },
};
export const PermissionDenied: Story = {
  args: {
    onDecision: async () => {
      throw new Error('Permission denied');
    },
  },
};
export const RtlOverflow: Story = {
  args: {
    items: [
      {
        ...first,
        name: 'الموافقة على الرابط الجديد للحفل القادم في الخامس عشر من يناير'.repeat(
          3
        ),
      },
    ],
  },
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};

import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';
import { ApprovalBar } from './ApprovalBar';
import { arabic, first, long, rtl, show } from './fixtures/reviews';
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
export const LongTitle: Story = { args: { items: [long] } };
export const Concert: Story = { args: { items: [show] } };
const failure = (message: string): Story => ({
  args: {
    onDecision: async () => {
      throw new Error(message);
    },
  },
});
export const OfflineRetry = failure('Offline');
export const ErrorSaving = failure('Save failed');
export const PermissionDenied = failure('Permission denied');
export const Pending: Story = {
  args: { onDecision: () => new Promise<void>(() => {}) },
};
export const Empty: Story = { args: { items: [] } };
export const RtlOverflow: Story = {
  args: { items: [arabic] },
  decorators: [rtl],
};
export const PartialQueue: Story = {
  args: { items: [{ ...first, actionable: false }, show] },
};

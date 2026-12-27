'use client';

import { type ComponentProps, useState } from 'react';
import { ApprovalBar } from '../ApprovalBar';

export function Queue(args: ComponentProps<typeof ApprovalBar>) {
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
}

export const failure = (message: string) => ({
  args: {
    onDecision: async () => {
      throw new Error(message);
    },
  },
});

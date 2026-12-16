import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import { RelativeTimeCell } from './RelativeTimeCell';

const NOW = Date.parse('2026-11-20T12:00:00.000Z');

function RtlFrame(Story: () => ReactNode) {
  return (
    <div dir='rtl' lang='ar'>
      <Story />
    </div>
  );
}

/**
 * Rendered states of the relative time cell: a timestamp far enough back to
 * read as days, and the cell in a right-to-left table.
 */
const meta = {
  title: 'Design System/Data Grid/Cells/RelativeTimeCell/States',
  component: RelativeTimeCell,
  parameters: { layout: 'centered' },
  args: {
    value: '2026-11-17T12:00:00.000Z',
    nowMs: NOW,
  },
} satisfies Meta<typeof RelativeTimeCell>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Long content: the largest compact value, a long-running day count. */
export const LongContentManyDays: Story = {
  args: { value: '2025-01-01T12:00:00.000Z' },
};

/** Right to left: the cell in an Arabic table. */
export const RtlOverflow: Story = {
  decorators: [RtlFrame],
};

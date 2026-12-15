import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import { MeterCell } from './MeterCell';

function RtlFrame(Story: () => ReactNode) {
  return (
    <div dir='rtl' lang='ar'>
      <Story />
    </div>
  );
}

/**
 * Rendered states of the meter cell: no engagement yet, a partially lit
 * meter, a fully lit meter, a meter the viewer may not read, and RTL.
 */
const meta = {
  title: 'Design System/Data Grid/Cells/MeterCell/States',
  component: MeterCell,
  parameters: { layout: 'centered' },
  args: { value: 70, label: 'Engagement' },
} satisfies Meta<typeof MeterCell>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: the fan has no engagement score yet. */
export const EmptyZero: Story = {
  args: { value: 0, label: 'Engagement' },
};

/** Partial: one bar lit out of five. */
export const PartialOneBar: Story = {
  args: { value: 20 },
};

/** Long content: a long label next to the meter. */
export const LongContentLabel: Story = {
  args: {
    value: 80,
    label: 'Audience engagement across every connected streaming provider',
  },
};

/** Permission denied: the score is hidden, so the meter reads as unrated. */
export const PermissionDeniedUnrated: Story = {
  args: { value: 0, label: 'Engagement hidden by permission' },
};

/** Right to left: the meter in an Arabic table. */
export const RtlOverflow: Story = {
  decorators: [RtlFrame],
};

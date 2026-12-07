import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import { NavSectionLabel } from './NavSectionLabel';

/** Rendered states of the sidebar section caption. */
const meta = {
  title: 'Dashboard/Nav/NavSectionLabel/States',
  component: NavSectionLabel,
  args: { sectionKey: 'follow-up', children: 'Follow-up' },
} satisfies Meta<typeof NavSectionLabel>;

export default meta;
type Story = StoryObj<typeof meta>;

function withRtl(StoryFn: () => ReactNode) {
  return <div dir='rtl'>{StoryFn()}</div>;
}

/** Empty: no label renders nothing. */
export const EmptyNoLabel: Story = { args: { children: undefined } };

/** Long content: a long caption stays in the rail without wrapping the row. */
export const LongContentCaption: Story = {
  args: { children: 'Follow-up on releases, audience replies and open tasks' },
};

/** Rtl: the caption mirrors in a right-to-left rail. */
export const RtlCaption: Story = {
  args: { children: 'المتابعة' },
  decorators: [withRtl],
};

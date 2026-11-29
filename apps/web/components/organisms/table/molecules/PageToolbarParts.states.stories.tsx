import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import { fn } from 'storybook/test';
import { PageToolbar, PageToolbarTabButton } from './PageToolbar';
import {
  PageToolbarFilterChip,
  PageToolbarPrimaryAction,
} from './PageToolbarParts';

/** Rendered states of the toolbar parts beyond the default stories. */
const meta = {
  title: 'Organisms/Table/Molecules/PageToolbarParts/States',
  component: PageToolbarFilterChip,
  parameters: { layout: 'padded' },
  args: { field: 'Type', value: 'Releases', onRemove: fn() },
} satisfies Meta<typeof PageToolbarFilterChip>;

export default meta;
type Story = StoryObj<typeof meta>;

function RtlFrame({ children }: Readonly<{ children: ReactNode }>) {
  return <div dir='rtl'>{children}</div>;
}

/** Empty: a toolbar with no filled slots renders no groups and no dividers. */
export const EmptyToolbar: Story = {
  render: () => <PageToolbar />,
};

/** Partial: only tabs and the primary action, so one divider at most. */
export const PartialSlots: Story = {
  render: args => (
    <PageToolbar
      tabs={<PageToolbarTabButton label='All' active onClick={fn()} />}
      filters={<PageToolbarFilterChip {...args} />}
      primaryAction={<PageToolbarPrimaryAction label='Add' onClick={fn()} />}
    />
  ),
};

/** Long content: a long applied value keeps the chip on one 28px line. */
export const LongContentChip: Story = {
  args: { value: 'Releases scheduled for the next ninety days' },
};

/** Rtl: field, separator, value and remove button mirror in order. */
export const RtlChip: Story = {
  args: { field: 'النوع', value: 'إصدارات' },
  decorators: [StoryFn => <RtlFrame>{StoryFn()}</RtlFrame>],
};

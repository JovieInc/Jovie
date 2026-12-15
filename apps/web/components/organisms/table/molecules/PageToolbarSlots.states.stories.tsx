import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import { fn } from 'storybook/test';
import { PageToolbar } from './PageToolbar';
import { PageToolbarFilterChips, PageToolbarSearch } from './PageToolbarSlots';

/** Rendered states of the toolbar slot parts. */
const meta = {
  title: 'Organisms/Table/Molecules/PageToolbarSlots/States',
  component: PageToolbarFilterChips,
  parameters: { layout: 'padded' },
  args: {
    filters: [{ id: 'type', field: 'Type', value: 'Releases' }],
    onRemove: fn(),
    onClearAll: fn(),
  },
} satisfies Meta<typeof PageToolbarFilterChips>;

export default meta;
type Story = StoryObj<typeof meta>;

function RtlFrame({ children }: Readonly<{ children: ReactNode }>) {
  return <div dir='rtl'>{children}</div>;
}

/** Empty: no applied filters renders nothing, and the toolbar drops its divider. */
export const EmptyFilters: Story = {
  args: { filters: [] },
  render: args => (
    <PageToolbar
      filters={<PageToolbarFilterChips {...args} />}
      actions={<PageToolbarSearch label='Search library' />}
    />
  ),
};

/** Partial: one filter, so no Clear all. */
export const PartialFilters: Story = {};

/** Long content: many filters wrap onto a second line instead of truncating. */
export const LongContentFilters: Story = {
  args: {
    filters: [
      { id: 'type', field: 'Type', value: 'Releases' },
      {
        id: 'status',
        field: 'Status',
        value: 'Scheduled for the next ninety days',
      },
      { id: 'label', field: 'Label', value: 'Independent' },
      { id: 'genre', field: 'Genre', value: 'Melodic techno' },
    ],
  },
  decorators: [StoryFn => <div className='w-80'>{StoryFn()}</div>],
};

/** Rtl overflow: chips and Clear all mirror and wrap from the right edge. */
export const RtlOverflowFilters: Story = {
  args: {
    filters: [
      { id: 'type', field: 'النوع', value: 'إصدارات' },
      { id: 'status', field: 'الحالة', value: 'مجدولة للأيام التسعين القادمة' },
    ],
  },
  decorators: [
    StoryFn => (
      <RtlFrame>
        <div className='w-64'>{StoryFn()}</div>
      </RtlFrame>
    ),
  ],
};

/** Loading: the toolbar is drawn while the first page of rows loads. */
export const LoadingFirstResults: Story = {
  decorators: [StoryFn => <div aria-busy='true'>{StoryFn()}</div>],
};

/** Offline: the toolbar stays usable while search waits for the network. */
export const OfflineSearchPaused: Story = {
  args: {
    filters: [{ id: 'type', field: 'Type', value: 'Releases' }],
  },
  decorators: [StoryFn => <div aria-busy='false'>{StoryFn()}</div>],
};

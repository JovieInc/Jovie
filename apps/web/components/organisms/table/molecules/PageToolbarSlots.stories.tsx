import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { PageToolbar, PageToolbarTabButton } from './PageToolbar';
import {
  PageToolbarAddMenu,
  PageToolbarFilterChips,
  PageToolbarSearch,
} from './PageToolbarSlots';

/** The Library toolbar assembled from the slot parts. */
const meta = {
  title: 'Organisms/Table/Molecules/PageToolbarSlots',
  component: PageToolbarFilterChips,
  parameters: { layout: 'padded' },
  args: {
    filters: [
      { id: 'type', field: 'Type', value: 'Releases' },
      { id: 'status', field: 'Status', value: 'Scheduled' },
    ],
    onRemove: fn(),
    onClearAll: fn(),
  },
} satisfies Meta<typeof PageToolbarFilterChips>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Tabs, applied filters, search at the end and the Add menu as the primary. */
export const LibraryToolbar: Story = {
  render: args => (
    <PageToolbar
      tabs={
        <>
          <PageToolbarTabButton label='All' active onClick={fn()} />
          <PageToolbarTabButton label='Releases' onClick={fn()} />
          <PageToolbarTabButton label='Videos' onClick={fn()} />
        </>
      }
      filters={<PageToolbarFilterChips {...args} />}
      actions={<PageToolbarSearch label='Search library' />}
      primaryAction={
        <PageToolbarAddMenu
          options={[
            { id: 'release', label: 'Release', onSelect: fn() },
            { id: 'youtube', label: 'YouTube Ledger', onSelect: fn() },
          ]}
        />
      }
    />
  ),
};

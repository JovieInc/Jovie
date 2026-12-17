import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type React from 'react';
import { DashboardsTable, type DashboardsTableRow } from './DashboardsTable';

/**
 * Rendered states of the dashboards table. The default stories live in
 * DashboardsTable.stories.tsx.
 */
const RtlFrame = (Story: () => React.JSX.Element) => (
  <div dir='rtl' lang='ar'>
    <Story />
  </div>
);

const meta = {
  title: 'Features/Views/DashboardsTable/States',
  component: DashboardsTable,
  parameters: { layout: 'padded' },
  args: {
    rows: [
      {
        id: 'row-1',
        title: 'Weekly snapshot',
        token: 'a'.repeat(32),
        source: 'agent',
        updatedAt: '2026-11-22T00:00:00.000Z',
      },
    ] satisfies DashboardsTableRow[],
  },
} satisfies Meta<typeof DashboardsTable>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Long titles and many rows keep the dense table rhythm. */
export const LongContentRows: Story = {
  args: {
    rows: Array.from({ length: 12 }, (_, index) => ({
      id: `row-${index}`,
      title:
        index % 3 === 0
          ? 'Fan growth by city, source and release for the last thirty days'
          : `Weekly snapshot ${index}`,
      token: String(index).padStart(32, 'a'),
      source: index % 2 === 0 ? 'agent' : 'user',
      updatedAt: '2026-11-22T00:00:00.000Z',
    })) satisfies DashboardsTableRow[],
  },
};

/** Right-to-left layout mirrors the table columns. */
export const RtlOverflow: Story = {
  decorators: [RtlFrame],
};

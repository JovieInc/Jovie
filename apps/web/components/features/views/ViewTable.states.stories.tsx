import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type React from 'react';
import { ViewTable } from './ViewTable';

/**
 * Rendered states of the view table. The default stories live in
 * ViewTable.stories.tsx.
 */
const RtlFrame = (Story: () => React.JSX.Element) => (
  <div dir='rtl' lang='ar'>
    <Story />
  </div>
);

const meta = {
  title: 'Features/Views/ViewTable/States',
  component: ViewTable,
  parameters: { layout: 'padded' },
  args: {
    caption: 'Fans by city',
    columns: [
      { key: 'city', label: 'City' },
      { key: 'fans', label: 'Fans' },
    ],
    rows: [{ city: 'Los Angeles', fans: 120 }],
  },
} satisfies Meta<typeof ViewTable>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Long cell values and many rows keep the dense table rhythm. */
export const LongContentCells: Story = {
  args: {
    rows: Array.from({ length: 14 }, (_, index) => ({
      city:
        index % 2 === 0
          ? 'Los Angeles, California, United States of America'
          : `City ${index}`,
      fans: index * 37,
    })),
  },
};

/** Right-to-left layout mirrors the table columns. */
export const RtlOverflow: Story = {
  decorators: [RtlFrame],
};

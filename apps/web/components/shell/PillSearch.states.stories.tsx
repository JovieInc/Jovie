import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { PillSearch } from './PillSearch';
import type { FilterPill } from './pill-search.types';

const samplePills: FilterPill[] = [
  { id: 'p1', field: 'status', op: 'is', values: ['live'] },
  { id: 'p2', field: 'artist', op: 'is not', values: ['Example Artist'] },
];

/** State coverage for the pill filter field; Empty lives in PillSearch.stories.tsx. */
const meta = {
  title: 'Shell/PillSearch States',
  component: PillSearch,
  parameters: { layout: 'centered' },
  decorators: [
    Story => (
      <div className='h-10 w-96 rounded-md border border-subtle bg-surface-0 px-2'>
        <Story />
      </div>
    ),
  ],
  args: {
    active: true,
    pills: [],
    onPillsChange: fn(),
    artistOptions: ['Example Artist', 'Second Artist'],
    titleOptions: ['Midnight Drive', 'Daylight'],
    albumOptions: ['Nocturne'],
    onClose: fn(),
  },
} satisfies Meta<typeof PillSearch>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Partial: two pills are active while only one field still has suggestions. */
export const PartialPillsAndOptions: Story = {
  args: {
    pills: samplePills,
    titleOptions: [],
    albumOptions: [],
  },
};

/** LongContent: pill values and suggestions far wider than the field. */
export const LongContentValues: Story = {
  args: {
    pills: [
      {
        id: 'p-long',
        field: 'artist',
        op: 'is',
        values: [
          'The Long Weekend Collective and the Northern Lights Choir',
          'Midnight Drive Through the Neon City',
        ],
      },
    ],
    artistOptions: [
      'The Long Weekend Collective and the Northern Lights Choir',
      'Midnight Drive Through the Neon City (Extended Club Mix)',
    ],
    titleOptions: [
      'Midnight Drive Through the Neon City (Extended Club Mix featuring the Late Night Strings)',
    ],
  },
};

/** RtlOverflow: the pill field inside a right-to-left filter bar. */
export const RtlArabicFrame: Story = {
  render: args => (
    <div dir='rtl' lang='ar' className='w-96'>
      <PillSearch {...args} />
    </div>
  ),
};

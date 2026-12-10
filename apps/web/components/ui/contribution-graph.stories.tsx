import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ContributionGraph } from './contribution-graph';
import type { ContributionData } from './contribution-graph.types';

function day(date: string, count: number, extra?: Partial<ContributionData>) {
  const level =
    count >= 6 ? 4 : count >= 4 ? 3 : count >= 2 ? 2 : count >= 1 ? 1 : 0;
  return { date, count, level, ...extra } satisfies ContributionData;
}

const yearData: readonly ContributionData[] = [
  day('2026-01-02', 3),
  day('2026-01-09', 6),
  day('2026-02-06', 2),
  day('2026-02-13', 9, {
    accentColor: '#11AFFF',
    label: 'Release day push',
  }),
  day('2026-03-06', 4),
  day('2026-03-13', 1, { accentMuted: true }),
  day('2026-04-03', 7),
];

const partialData: readonly ContributionData[] = [
  day('2026-05-01', 2),
  day('2026-05-08', 5, { accentMuted: true }),
];

const longLabels: readonly ContributionData[] = [
  day('2026-06-05', 4, {
    label:
      'Announce the autumn release campaign with the full touring party and press list',
  }),
];

const meta = {
  title: 'UI/ContributionGraph',
  component: ContributionGraph,
  parameters: { layout: 'padded' },
  decorators: [
    Story => (
      <div className='w-full max-w-3xl bg-page p-6'>
        <Story />
      </div>
    ),
  ],
  args: {
    data: yearData,
    year: 2026,
  },
} satisfies Meta<typeof ContributionGraph>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: the source has no contributions, so every cell paints at rest. */
export const EmptyYear: Story = {
  args: { data: [] },
};

/** Partial: only a few weeks carry data and one active day is muted. */
export const PartialSparseYear: Story = {
  args: { data: partialData },
};

/** LongContent: an activity label far longer than the tooltip line. */
export const LongContentLabels: Story = {
  args: { data: longLabels },
};

/** RtlOverflow: the calendar inside a right-to-left dashboard card. */
export const RtlArabicFrame: Story = {
  render: args => (
    <div dir='rtl' lang='ar'>
      <ContributionGraph {...args} />
    </div>
  ),
};

/** Without legend: the compact graph used inside a stat tile. */
export const WithoutLegend: Story = {
  args: { showLegend: false },
};

import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { SummerOpsCard } from '@/lib/ovie/ops-card';
import { ChatOpsDataCard } from './ChatOpsDataCard';

const shippingCard: SummerOpsCard = {
  schema: 'summer.ops-card.v1',
  kind: 'shipping',
  title: 'Shipping lanes',
  state: 'fresh',
  observedAt: '2026-09-27T09:00:00.000Z',
  source: 'ubuntu-operational-truth',
  facts: [
    { label: 'Merge queue', value: '3' },
    { label: 'Running tasks', value: '2' },
    { label: 'Blocked', value: 'Not measured' },
  ],
  series: {
    label: 'Live counts',
    points: [
      { label: 'Queued', value: 3 },
      { label: 'Running', value: 2 },
      { label: 'Blocked', value: 1 },
    ],
  },
};

const meta = {
  title: 'Jovie/Components/ChatOpsDataCard',
  component: ChatOpsDataCard,
  parameters: {
    layout: 'centered',
  },
  decorators: [
    Story => (
      <div className='w-full max-w-3xl'>
        <Story />
      </div>
    ),
  ],
  args: {
    card: shippingCard,
  },
} satisfies Meta<typeof ChatOpsDataCard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Fresh: Story = {};

export const WithSummary: Story = {
  args: {
    summary: 'Shipping read complete. 3 queued, 2 running.',
  },
};

export const DegradedNoSeries: Story = {
  args: {
    card: {
      ...shippingCard,
      state: 'degraded',
      observedAt: null,
      series: null,
      facts: [
        { label: 'Merge queue', value: 'Not measured' },
        { label: 'Running tasks', value: 'Not measured' },
      ],
    },
  },
};

/** Empty: no facts and no series, only the title and state. */
export const EmptyNoFacts: Story = {
  args: {
    card: { ...shippingCard, facts: [], series: null },
  },
};

/** Long content: long labels and values truncate inside the grid. */
export const LongContentTruncated: Story = {
  args: {
    card: {
      ...shippingCard,
      title:
        'Shipping lanes across every repository, environment and deploy target',
      facts: [
        {
          label: 'Merge queue depth across all protected branches',
          value: 'Three pull requests waiting on required checks',
        },
        { label: 'Running tasks', value: '2' },
      ],
      series: {
        label: 'Live counts by lane',
        points: [
          { label: 'Queued behind a very long lane name', value: 3 },
          { label: 'Running', value: 2 },
        ],
      },
    },
  },
};

/** Rtl: the card mirrors in a right-to-left layout. */
export const RtlCard: Story = {
  args: {
    card: {
      ...shippingCard,
      title: 'مسارات الشحن',
      facts: [{ label: 'قائمة الدمج', value: '3' }],
      series: null,
    },
  },
  decorators: [
    function RtlFrame(Story) {
      return (
        <div dir='rtl' className='w-full max-w-3xl'>
          <Story />
        </div>
      );
    },
  ],
};

const revenueCard: SummerOpsCard = {
  schema: 'summer.ops-card.v1',
  kind: 'revenue',
  title: 'Revenue',
  state: 'fresh',
  observedAt: '2026-11-28T18:00:00.000Z',
  source: 'Stripe',
  hero: {
    label: 'MRR',
    value: '$2,500',
    was: '$1,250',
    delta: {
      value: '+100%',
      direction: 'up',
      polarity: 'higher-is-better',
      basis: 'vs 30 days ago',
    },
  },
  facts: [
    { label: 'MRR', value: '$2,500' },
    { label: 'Paying', value: '2' },
    { label: '30 days ago', value: '$1,250' },
  ],
  series: {
    label: 'MRR',
    unit: 'USD',
    points: [
      { label: '30 days ago', value: 1250 },
      { label: '7 days ago', value: 2500 },
      { label: 'Now', value: 2500 },
    ],
  },
};

/** Revenue: the hero number with its change, then supporting tiles. */
export const RevenueHero: Story = { args: { card: revenueCard } };

/** Growth: tone dots, a was line, and a fall that is good news. */
export const GrowthTiles: Story = {
  args: {
    card: {
      schema: 'summer.ops-card.v1',
      kind: 'growth',
      title: 'Activation this week',
      state: 'fresh',
      observedAt: '2026-11-28T18:00:00.000Z',
      source: 'Jovie database',
      hero: {
        label: 'Activated artists',
        value: '14',
        tone: 'good',
        target: 'Target 20',
        delta: {
          value: '+4',
          direction: 'up',
          polarity: 'higher-is-better',
          basis: 'vs last week',
        },
      },
      facts: [
        {
          label: 'Churned',
          value: '1',
          tone: 'good',
          was: '3',
          delta: {
            value: '−2',
            direction: 'down',
            polarity: 'lower-is-better',
          },
        },
        { label: 'Signups', value: '22', tone: 'neutral', was: '18' },
        { label: 'Time to first post', value: 'Not measured' },
      ],
      series: null,
    },
  },
};

/** Stale: the numbers stay, with a plain line saying they may be old. */
export const StaleRevenue: Story = {
  args: { card: { ...revenueCard, state: 'stale' } },
};

/** Error: the source could not be read, so nothing measured and no chart. */
export const ErrorUnavailable: Story = {
  args: {
    card: {
      ...revenueCard,
      state: 'unavailable',
      summary: 'Stripe could not be read just now.',
      hero: { label: 'MRR', value: 'Not measured' },
      facts: [{ label: 'MRR', value: 'Not measured' }],
      series: null,
    },
  },
};

/** Permission denied: Summer has no access to the source. */
export const PermissionDenied: Story = {
  args: {
    card: {
      ...revenueCard,
      state: 'unauthorized',
      hero: { label: 'MRR', value: 'Not measured' },
      facts: [{ label: 'MRR', value: 'Not measured' }],
      series: null,
    },
  },
};

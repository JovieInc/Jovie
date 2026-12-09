import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, screen } from 'storybook/test';
import { GrowthBoard, type GrowthBoardRow } from './GrowthBoard';

/**
 * State coverage for the growth board; the default look lives in
 * GrowthBoard.stories.tsx.
 */
const baseRows: readonly GrowthBoardRow[] = [
  {
    id: 'via-jovie-footer',
    name: 'Via Jovie footer',
    rung: 0,
    paid: 8,
    loadedCac: { median: 24, lower: 18, upper: 39 },
    paybackMonths: { median: 3.8, lower: 2.7, upper: 6.9 },
    decision: { label: 'Review', date: '2027-01-04' },
  },
  { id: 'seo-gsc-pages', name: 'SEO pages' },
];

const meta = {
  title: 'Admin/Growth Board States',
  component: GrowthBoard,
  args: { rows: baseRows },
} satisfies Meta<typeof GrowthBoard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Partial: a channel with a rung but no CAC, payback or decision yet. */
export const PartialUnmeasured: Story = {
  args: {
    rows: [{ id: 'artist-referral', name: 'Artist referral', rung: 1 }],
  },
  play: async () => {
    await expect(screen.getByText('Artist referral')).toBeVisible();
    await expect(screen.getAllByText(/unknown/i).length).toBeGreaterThan(0);
  },
};

/** Long content: long channel names and decision labels wrap in the row. */
export const LongContent: Story = {
  args: {
    rows: [
      {
        ...baseRows[0],
        name: 'Creator referral programme across the newsletter, the release page and the profile contact block',
        decision: {
          label:
            'Hold until the loaded CAC interval narrows below the target and a second cohort confirms the payback',
          date: '2027-02-14',
        },
      },
    ],
  },
  play: async () => {
    await expect(screen.getByText(/Creator referral programme/)).toBeVisible();
  },
};

/** Permission denied: locked and held channels stay visible but not actionable. */
export const PermissionDeniedLocked: Story = {
  args: {
    rows: [
      {
        id: 'ads-prospecting',
        name: 'Prospecting ads',
        decision: { label: 'Locked' },
      },
      {
        id: 'ads-retargeting',
        name: 'Retargeting ads',
        decision: { label: 'Held' },
      },
    ],
  },
  play: async () => {
    await expect(screen.getByText('Locked')).toBeVisible();
    await expect(screen.getByText('Held')).toBeVisible();
  },
};

/** RTL overflow: Arabic channel names keep the numeric columns aligned. */
export const RtlOverflow: Story = {
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
  ],
  args: {
    rows: [{ id: 'rtl-row', name: 'روابط صفحة الفنان', rung: 2, paid: 4 }],
  },
  play: async () => {
    await expect(screen.getByText('روابط صفحة الفنان')).toBeVisible();
  },
};

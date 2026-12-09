import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { GrowthBoard } from './GrowthBoard';

const meta = {
  title: 'Admin/Growth Board',
  component: GrowthBoard,
  args: {
    rows: [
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
      { id: 'artist-referral', name: 'Artist referral' },
      {
        id: 'ads-retargeting',
        name: 'Retargeting ads',
        decision: { label: 'Held' },
      },
      {
        id: 'ads-prospecting',
        name: 'Prospecting ads',
        decision: { label: 'Locked' },
      },
    ],
  },
} satisfies Meta<typeof GrowthBoard>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Desktop: Story = {};

export const Mobile: Story = {
  decorators: [
    Story => (
      <div className='mx-auto max-w-96'>
        <Story />
      </div>
    ),
  ],
};

export const Loading: Story = { args: { rows: undefined } };
export const Empty: Story = { args: { rows: [] } };

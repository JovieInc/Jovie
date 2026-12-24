import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { MarketingClickBeacon } from './MarketingClickBeacon';

const meta = {
  title: 'Tracking/MarketingClickBeacon',
  component: MarketingClickBeacon,
  parameters: { layout: 'centered' },
} satisfies Meta<typeof MarketingClickBeacon>;

export default meta;

export const Default: StoryObj<typeof MarketingClickBeacon> = {
  render: () => (
    <div className='min-h-40 bg-base p-8 text-primary-token'>
      <p className='text-sm'>
        The click beacon mounts with no visible chrome. It records one event for
        each click on a marketing button that names one.
      </p>
      <MarketingClickBeacon />
    </div>
  ),
};

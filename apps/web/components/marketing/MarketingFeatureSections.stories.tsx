import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import {
  MarketingFeatureBeside,
  MarketingFeatureClosing,
  MarketingFeatureOverTime,
  MarketingFeatureWide,
} from './MarketingFeatureSections';

const meta = {
  title: 'Marketing/FeatureLayout',
  parameters: { layout: 'fullscreen' },
  decorators: [
    Story => (
      <div className='bg-base text-primary-token'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

const owner =
  'apps/web/components/marketing/MarketingFeatureSections.stories.tsx';

const product = (
  <div className='rounded-lg bg-surface-1 p-6 text-sm text-secondary-token'>
    Slow Weather on a streaming service
  </div>
);

export const BesideRight: Story = {
  render: () => (
    <MarketingFeatureBeside
      headingId='story-beside'
      owner={owner}
      title='The right Ivo Lindqvist.'
      support='Jovie found this name. Add it, or say it is not you.'
    >
      {product}
    </MarketingFeatureBeside>
  ),
};

export const BesideLeft: Story = {
  render: () => (
    <MarketingFeatureBeside
      headingId='story-beside-flip'
      owner={owner}
      title='Still missing one? Paste it.'
      support='Paste the service Jovie has not found yet.'
      flip
    >
      {product}
    </MarketingFeatureBeside>
  ),
};

export const WideUnder: Story = {
  render: () => (
    <MarketingFeatureWide
      headingId='story-wide'
      owner={owner}
      title='Then listeners can pick it.'
      support='The person you invited opens up on your release page.'
    >
      {product}
    </MarketingFeatureWide>
  ),
};

export const OverTime: Story = {
  render: () => (
    <MarketingFeatureOverTime
      headingId='story-over-time'
      owner={owner}
      title='One link, all the way to release day.'
      support='The same address from the day the cover is shown until the record is out.'
      states={[
        {
          id: 'cover',
          label: 'Cover shown',
          product: (
            <div className='bg-surface-1 p-6 text-center text-sm'>
              Cover shown
            </div>
          ),
        },
        {
          id: 'out',
          label: 'Out',
          product: (
            <div className='bg-surface-1 p-6 text-center text-sm'>Out</div>
          ),
        },
        {
          id: 'held',
          label: 'Held',
          product: (
            <div className='bg-surface-1 p-6 text-center text-sm'>Held</div>
          ),
        },
      ]}
    />
  ),
};

export const ClosingCover: Story = {
  render: () => (
    <MarketingFeatureClosing
      headingId='story-close'
      owner={owner}
      title='Start with the releases you have.'
      primaryCta={{ href: '/start', label: 'Create a Smart Link' }}
      coverSrc='/img/demo-artists/ivo-lindqvist/backdrops/night-ferry.webp'
    />
  ),
};

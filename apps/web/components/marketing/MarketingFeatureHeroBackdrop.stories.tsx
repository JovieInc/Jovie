import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { MarketingFeatureHeroBackdrop } from './MarketingFeatureHeroBackdrop';

const meta = {
  title: 'Marketing/Heroes/MarketingFeatureHeroBackdrop',
  component: MarketingFeatureHeroBackdrop,
  parameters: { layout: 'fullscreen' },
  decorators: [
    Story => (
      <div
        data-hero-kind='phone'
        className='marketing-feature-hero relative h-svh bg-base'
      >
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof MarketingFeatureHeroBackdrop>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Slow Weather's cover, rain on glass, out of focus. */
export const RainyWindow: Story = { args: { picture: 'rainy-window' } };

/** The demo photo, a white building, out of focus. */
export const WhiteBuilding: Story = { args: { picture: 'white-building' } };

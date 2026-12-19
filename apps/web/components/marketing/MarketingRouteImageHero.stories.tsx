import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { MarketingRouteImageHero } from './MarketingRouteImageHero';

const meta = {
  title: 'Marketing/MarketingRouteImageHero',
  component: MarketingRouteImageHero,
  parameters: {
    layout: 'fullscreen',
  },
} satisfies Meta<typeof MarketingRouteImageHero>;

export default meta;
type Story = StoryObj<typeof meta>;

// Real /developers hero.
export const Developers: Story = {
  args: {
    id: 'developers',
    media: <img src='/images/hero/developers-hero.webp' alt='' />,
    accent: 'purple',
    eyebrow: (
      <p className='text-sm font-medium text-tertiary-token'>Developers</p>
    ),
    title: 'Jovie API for public profiles',
    lede: "Read public profiles, releases, events, and merch with Jovie's anonymous, read-only API. Start with the contract, then follow the links returned for each profile.",
  },
};

// Real /api-versioning hero.
export const ApiVersioning: Story = {
  args: {
    id: 'api-versioning',
    media: <img src='/images/hero/api-versioning-hero.webp' alt='' />,
    accent: 'pink',
    eyebrow: (
      <p className='text-sm font-medium text-tertiary-token'>
        Public API policy
      </p>
    ),
    title: 'API versioning and deprecation policy',
    lede: "The canonical lifecycle contract for Jovie's public artist API. It explains how versions change and how genuine retirement will be signaled.",
  },
};

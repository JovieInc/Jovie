import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { MarketingCenteredStageHero } from './MarketingCenteredStageHero';

const meta = {
  title: 'Marketing/Heroes/MarketingCenteredStageHero',
  component: MarketingCenteredStageHero,
  parameters: { layout: 'fullscreen' },
  decorators: [
    Story => (
      <div className='bg-base text-primary-token'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof MarketingCenteredStageHero>;

export default meta;
type Story = StoryObj<typeof meta>;

const stage = (
  <ul className='flex list-none flex-col gap-3 p-0'>
    {['Spotify', 'Apple Music', 'Tidal', 'Deezer', 'Pandora'].map(service => (
      <li
        key={service}
        className='flex items-center justify-between rounded-lg bg-surface-1 px-4 py-3 text-sm text-secondary-token'
      >
        <span>{service}</span>
        <span className='font-mono text-tertiary-token'>Saved link</span>
      </li>
    ))}
  </ul>
);

export const FeaturePage: Story = {
  args: {
    headingId: 'story-stage-title',
    owner:
      'apps/web/components/marketing/MarketingCenteredStageHero.stories.tsx',
    title: 'DSP links',
    support: 'One outbound link per service. A saved URL opens that service.',
    primaryCta: { href: '/start', label: 'Claim your profile' },
    quietLink: { href: '/product', label: 'Product' },
    stageTestId: 'story-stage',
    children: stage,
  },
};

/** Route opening: words centred, then link, phone, places. Unused by live pages. */
export const RouteOpening: Story = {
  args: {
    ...FeaturePage.args,
    opening: 'route',
    title: 'Send one link. Fans pick where to listen.',
    support: 'One address for the release, wherever listeners stream.',
    mediaTestId: 'story-route-phone',
    routeLink: (
      <p className='text-sm text-secondary-token'>jov.ie/l/slow-weather</p>
    ),
    routePlaces: (
      <ul className='list-none p-0 text-sm text-secondary-token'>
        <li>Spotify</li>
        <li>Apple Music</li>
        <li>Deezer</li>
      </ul>
    ),
    children: (
      <div className='px-6 pt-12 text-center'>
        <p className='text-lg font-semibold'>Slow Weather</p>
        <p className='text-sm text-tertiary-token'>Ivo Lindqvist</p>
      </div>
    ),
  },
};

export const ContainedDemo: Story = {
  args: {
    ...FeaturePage.args,
    title: 'Share your work with one link.',
    support: 'One link for your release, wherever listeners stream.',
    stageFit: 'contain',
    children: (
      <div className='mx-auto w-full max-w-sm rounded-4xl border border-white/10 bg-surface-1 p-6 text-center'>
        <p className='text-lg font-semibold'>The Deep End</p>
        <p className='text-sm text-tertiary-token'>Tim White</p>
      </div>
    ),
  },
};

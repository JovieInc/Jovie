import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { MarketingFeatureHero } from './MarketingFeatureHero';
import { MarketingFeatureHeroBackdrop } from './MarketingFeatureHeroBackdrop';

const meta = {
  title: 'Marketing/Heroes/MarketingFeatureHero',
  component: MarketingFeatureHero,
  parameters: { layout: 'fullscreen' },
  decorators: [
    Story => (
      <div className='bg-base text-primary-token'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof MarketingFeatureHero>;

export default meta;
type Story = StoryObj<typeof meta>;

const rows = (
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

/** A compact product panel beside the copy, 700px wide at 1.5x. */
export const Panel: Story = {
  args: {
    kind: 'panel',
    headingId: 'story-feature-title',
    owner: 'apps/web/components/marketing/MarketingFeatureHero.stories.tsx',
    title: 'DSP links',
    support: 'One outbound link per service.',
    primaryCta: { href: '/start', label: 'Claim your profile' },
    quietLink: { href: '/product', label: 'Product' },
    mediaTestId: 'story-feature-media',
    children: rows,
  },
};

/** One phone rising from the bottom edge of the first screen. */
export const Phone: Story = {
  args: {
    ...Panel.args,
    kind: 'phone',
    title: 'Pre-save',
    support: 'The unreleased page counts down to the release date.',
    children: (
      <div className='px-6 pt-12 text-center'>
        <p className='text-lg font-semibold'>Slow Weather</p>
        <p className='text-sm text-tertiary-token'>Example creator</p>
      </div>
    ),
  },
};

/** The release's own picture, out of focus, in place of the soft light. */
export const PhoneWithBackdrop: Story = {
  args: {
    ...Phone.args,
    backdrop: <MarketingFeatureHeroBackdrop picture='rainy-window' />,
  },
};

/** A full app screen under centred copy. */
export const Wide: Story = {
  args: { ...Panel.args, kind: 'wide', title: 'Make your work easy to find.' },
};

/** Words centred, then the link, the phone, and the places. Live pages do not use this. */
export const Route: Story = {
  args: {
    ...Phone.args,
    kind: 'route',
    title: 'Send one link. Fans pick where to listen.',
    support: 'One address for the release, wherever listeners stream.',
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
  },
};

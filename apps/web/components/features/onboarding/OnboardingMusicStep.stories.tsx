import '../../../styles/system-b-app.css';
import { Button } from '@jovie/ui';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import { OnboardingMusicStep } from './OnboardingMusicStep';
import { OnboardingStepFrame } from './OnboardingStepFrame';

const TITLES = [
  'Slow Weather',
  'Night Ferry',
  'Low Tide',
  'Star Trails',
  'Dunes',
];
const HUES = [325, 178, 182, 255, 345];

const cover = (index: number) =>
  `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="hsl(${HUES[index]} 35% 40%)"/><stop offset="1" stop-color="hsl(${HUES[index]} 40% 9%)"/></linearGradient></defs><rect width="300" height="300" fill="url(#g)"/></svg>`
  )}`;

const catalog = (shown: number, total: number, firstReleaseYear?: number) => ({
  total,
  ...(firstReleaseYear ? { firstReleaseYear } : {}),
  releases: TITLES.slice(0, shown).map((title, index) => ({
    id: `release-${index}`,
    title,
    releaseType: 'single' as const,
    releaseDate: `${2026 - index}-01-01`,
    artworkUrl: cover(index),
    spotifyUrl: `https://open.spotify.com/album/${index}`,
  })),
});

const artist = {
  id: '4Z8W4fKeB5YxbusRsdQVPb',
  name: 'Ivo Lindqvist',
  url: 'https://open.spotify.com/artist/4Z8W4fKeB5YxbusRsdQVPb',
  imageUrl: cover(0),
};

const meta = {
  title: 'Features/Onboarding/OnboardingMusicStep',
  component: OnboardingMusicStep,
  parameters: {
    layout: 'fullscreen',
    chromatic: { viewports: [390, 1440] },
  },
  args: {
    artist: { ...artist, catalog: catalog(5, 12, 2019) },
    loading: false,
    conflict: null,
    signInHref: '/signin',
    onConfirm: () => {},
    onReject: () => {},
  },
  decorators: [
    Story => (
      <OnboardingStepFrame
        leading={
          <Button variant='ghost' size='sm' className='-ml-2.5 mt-2 shrink-0'>
            Back
          </Button>
        }
      >
        <Story />
      </OnboardingStepFrame>
    ),
  ],
} satisfies Meta<typeof OnboardingMusicStep>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('heading', { name: 'Is this you?' })
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'That’s Me' })
    ).toBeEnabled();
  },
};

export const Loading: Story = {
  args: { artist: { ...artist, catalog: null }, loading: true },
};

/** A pasted link: nothing is known until Spotify answers. */
export const LoadingFromLink: Story = {
  args: { artist: null, loading: true },
};

export const Disabled: Story = { args: { disabled: true } };

export const ThreeReleases: Story = {
  args: { artist: { ...artist, catalog: catalog(3, 3, 2024) } },
};

export const TwoReleases: Story = {
  args: { artist: { ...artist, catalog: catalog(2, 2, 2025) } },
};

export const OneRelease: Story = {
  args: { artist: { ...artist, catalog: catalog(1, 1, 2026) } },
};

export const EmptyCatalog: Story = {
  args: { artist: { ...artist, catalog: catalog(0, 0) } },
};

/** Spotify did not answer: only the name they picked is known. */
export const PartialProviderDown: Story = {
  args: { artist: { ...artist, imageUrl: null, catalog: null } },
};

export const ErrorAlreadyClaimed: Story = {
  args: {
    conflict:
      'This artist already has a Jovie profile. Sign in with the original account or use the verified profile claim flow.',
  },
};

export const LongContent: Story = {
  args: {
    artist: {
      ...artist,
      name: 'The Extraordinarily Long Named Orchestra of Lindqvist and Sons and Everyone They Ever Met',
      catalog: catalog(5, 1204, 1968),
    },
  },
};

export const Rtl: Story = {
  args: { artist: { ...artist, name: 'فيروز', catalog: catalog(5, 88, 1957) } },
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};

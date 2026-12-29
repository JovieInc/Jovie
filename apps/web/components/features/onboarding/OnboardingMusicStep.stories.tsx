import '../../../styles/system-b-app.css';
import { Button } from '@jovie/ui';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import { OnboardingAddressStep } from './OnboardingAddressStep';
import {
  OnboardingMusicStep,
  type OnboardingMusicStepProps,
} from './OnboardingMusicStep';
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
  id: 'FictionalSun0000000001',
  name: 'Ivo Lindqvist',
  url: 'https://open.spotify.com/artist/FictionalSun0000000001',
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

export const OtherAccount: Story = {
  args: { ...ErrorAlreadyClaimed.args, signInHref: null },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('button', { name: 'Switch Account' })
    ).toBeEnabled();
    await expect(canvas.getByRole('button', { name: 'Not me' })).toBeEnabled();
    await expect(canvas.getByRole('status')).toHaveTextContent(
      'Ivo Lindqvist is already on Jovie'
    );
  },
};

function ClaimSteps(props: OnboardingMusicStepProps) {
  const [accepted, setAccepted] = useState(false);
  return accepted ? (
    <OnboardingAddressStep
      handle='ivolindqvist'
      onHandleChange={() => {}}
      onConfirm={() => {}}
    />
  ) : (
    <OnboardingMusicStep {...props} onConfirm={() => setAccepted(true)} />
  );
}

function mockClaimStart(status: number) {
  return () => {
    const previous = window.fetch;
    window.fetch = (input, init) => {
      const url = new URL(
        input instanceof Request ? input.url : String(input),
        location.origin
      );
      if (url.pathname === '/claim/start') {
        const matches =
          url.searchParams.get('spotify') === artist.id &&
          new Headers(init?.headers).get('X-Jovie-Onboarding') === 'music';
        return Promise.resolve(
          new Response(null, { status: matches ? status : 400 })
        );
      }
      if (url.pathname === '/api/handle/check')
        return Promise.resolve(
          Response.json({ available: true, reason: 'available' })
        );
      return previous(input, init);
    };
    return () => {
      window.fetch = previous;
    };
  };
}

export const Unclaimed: Story = {
  args: { unclaimed: true },
  render: args => <ClaimSteps {...args} />,
  beforeEach: mockClaimStart(204),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const answer = canvas.getByRole('button', { name: 'That’s Me' });
    const position = answer.getBoundingClientRect();
    const reject = canvas.getByRole('button', { name: 'Not me' });
    await expect(reject.getBoundingClientRect().top - position.bottom).toBe(14);
    if (window.innerWidth === 390) {
      const covers = canvas.getByRole('list', { name: 'Releases' });
      await expect(position.top - covers.getBoundingClientRect().bottom).toBe(
        52
      );
    }
    await userEvent.click(answer);
    await expect(
      await canvas.findByRole('heading', { name: 'Pick your address' })
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Continue' }).getBoundingClientRect()
        .top
    ).toBe(position.top);
    await expect(
      canvas.queryByRole('heading', { name: 'Is this you?' })
    ).toBeNull();
  },
};

export const Offline: Story = {
  ...Unclaimed,
  beforeEach: mockClaimStart(503),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'That’s Me' }));
    await expect(
      await canvas.findByRole('button', { name: 'Try Again' })
    ).toBeEnabled();
  },
};

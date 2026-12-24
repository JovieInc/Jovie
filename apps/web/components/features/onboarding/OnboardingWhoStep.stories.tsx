import '../../../styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { type ReactNode, useEffect, useState } from 'react';
import { expect, within } from 'storybook/test';
import { OnboardingStepFrame } from './OnboardingStepFrame';
import { OnboardingWhoStep } from './OnboardingWhoStep';

const SEARCH_ROUTE = '/api/spotify/search';
type SearchRespond = () => Promise<Response>;

const artist = (id: string, name: string, followers: number, extra = {}) => ({
  id,
  name,
  url: `https://open.spotify.com/artist/${id}`,
  popularity: 10,
  followers,
  ...extra,
});

const matches: SearchRespond = async () =>
  Response.json([
    artist('4Z8W4fKeB5YxbusRsdQVPb', 'Ivo Lindqvist', 12_400),
    artist('1vCWHaC5f2uS3yhpwWbIA6', 'Ivo Lindqvist', 310, {
      isClaimed: true,
    }),
  ]);

/** Serves the Spotify search from the story, never the network. */
function SearchRouteFixture({
  respond,
  children,
}: Readonly<{ respond: SearchRespond; children: ReactNode }>) {
  const [restore] = useState(() => {
    const original = globalThis.fetch;
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes(SEARCH_ROUTE)) return respond();
      return original(input, init);
    }) as typeof fetch;
    return () => {
      globalThis.fetch = original;
    };
  });
  useEffect(() => restore, [restore]);
  return <>{children}</>;
}

const searchWith = (respond: SearchRespond) => [
  function WithSearchRoute(Story: () => ReactNode) {
    return (
      <SearchRouteFixture respond={respond}>
        <Story />
      </SearchRouteFixture>
    );
  },
];

const meta = {
  title: 'Features/Onboarding/OnboardingWhoStep',
  component: OnboardingWhoStep,
  parameters: {
    layout: 'fullscreen',
    chromatic: { viewports: [390, 1440] },
  },
  args: {
    onSelectArtist: () => {},
    onStartFromScratch: () => {},
    onSubmitLink: () => {},
  },
  decorators: [
    Story => (
      <OnboardingStepFrame>
        <Story />
      </OnboardingStepFrame>
    ),
  ],
} satisfies Meta<typeof OnboardingWhoStep>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('heading', { name: 'Who are you?' })
    ).toBeVisible();
    await expect(
      canvas.getByRole('combobox', { name: 'Who are you?' })
    ).toHaveFocus();
  },
};

export const Matches: Story = {
  args: { initialQuery: 'Ivo Lindqvist' },
  decorators: searchWith(matches),
};

export const Loading: Story = {
  args: { initialQuery: 'Ivo Lindqvist' },
  decorators: searchWith(() => new Promise(() => {})),
};

export const EmptyNoMatch: Story = {
  args: { initialQuery: 'zzqxv' },
  decorators: searchWith(async () => Response.json([])),
};

export const ErrorProviderDown: Story = {
  args: { initialQuery: 'Ivo Lindqvist' },
  decorators: searchWith(async () =>
    Response.json({ error: 'Service unavailable' }, { status: 503 })
  ),
};

export const Offline: Story = {
  args: { initialQuery: 'Ivo Lindqvist' },
  decorators: searchWith(() =>
    Promise.reject(new TypeError('Failed to fetch'))
  ),
};

/** Spotify returned no photo and no follower count for the match. */
export const PartialMatch: Story = {
  args: { initialQuery: 'Ivo Lindqvist' },
  decorators: searchWith(async () =>
    Response.json([
      {
        id: '4Z8W4fKeB5YxbusRsdQVPb',
        name: 'Ivo Lindqvist',
        url: 'https://open.spotify.com/artist/4Z8W4fKeB5YxbusRsdQVPb',
        popularity: 0,
      },
    ])
  ),
};

export const LongContent: Story = {
  args: {
    initialQuery: 'The Extraordinarily Long Named Orchestra of Lindqvist',
  },
  decorators: searchWith(async () =>
    Response.json([
      artist(
        '4Z8W4fKeB5YxbusRsdQVPb',
        'The Extraordinarily Long Named Orchestra of Lindqvist and Sons',
        99_000
      ),
    ])
  ),
};

export const Rtl: Story = {
  args: { initialQuery: 'فيروز' },
  decorators: [
    ...searchWith(async () =>
      Response.json([artist('6NLCrvXmf6RbVFcGObWEqj', 'فيروز', 99_000)])
    ),
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};

export const Disabled: Story = {
  args: { disabled: true },
};

export const PastedLink: Story = {
  args: {
    initialQuery: 'https://open.spotify.com/artist/4tZwfgrHOc3mvqYlEYSvVi',
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: 'Continue' })
    ).toBeVisible();
  },
};

export const WithVerification: Story = {
  args: { verification: <p>One quick check before we send</p> },
};

export const WithRecovery: Story = {
  args: { recovery: <p>That did not send. Try again.</p> },
};

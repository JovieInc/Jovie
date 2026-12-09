import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { type ReactNode, useEffect, useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import { OnboardingDspStep } from './OnboardingDspStep';

type ApiMock = (request: {
  url: URL;
  init?: RequestInit;
}) => Response | Promise<Response> | undefined;

type Respond = () => Response | Promise<Response>;

const SEARCH_PATH = '/api/spotify/search';

/**
 * The artist search runs from the component's own reducer, so a state story
 * drives the real search against a per-story `/api/spotify/search` handler.
 * The handler is registered before the first render and removed on unmount.
 */
function SearchFixture({
  respond,
  children,
}: Readonly<{ respond: Respond; children: ReactNode }>) {
  const [restore] = useState(() => {
    const apiWindow = window as Window & { __jovieApiMock?: ApiMock };
    const previous = apiWindow.__jovieApiMock;
    apiWindow.__jovieApiMock = request =>
      request.url.pathname === SEARCH_PATH ? respond() : previous?.(request);
    return () => {
      apiWindow.__jovieApiMock = previous;
    };
  });
  useEffect(() => restore, [restore]);
  return <>{children}</>;
}

function withSearch(respond: Respond): Decorator {
  return function SearchApiDecorator(Story) {
    return (
      <SearchFixture respond={respond}>
        <Story />
      </SearchFixture>
    );
  };
}

const withFrame: Decorator = function DspFrameDecorator(Story) {
  return (
    <div className='w-full max-w-2xl bg-page p-8 text-primary-token'>
      <Story />
    </div>
  );
};

const artist = (
  id: string,
  name: string,
  extra: Record<string, unknown> = {}
) => ({
  id,
  name,
  url: `https://open.spotify.com/artist/${id}`,
  popularity: 70,
  ...extra,
});

const results = [
  artist('nova-crown', 'Nova Crown', { followers: 128_400, isClaimed: false }),
  artist('velvet-route', 'Velvet Route', { followers: 4_210 }),
];

const meta = {
  title: 'Features/Dashboard/Organisms/Onboarding/OnboardingDspStep/States',
  component: OnboardingDspStep,
  parameters: { layout: 'centered' },
  args: {
    title: 'Connect your music',
    isTransitioning: false,
    onConnected: () => {},
    onSkip: () => {},
  },
  decorators: [withFrame],
} satisfies Meta<typeof OnboardingDspStep>;

export default meta;
type Story = StoryObj<typeof meta>;

const searchField = (canvas: ReturnType<typeof within>) =>
  canvas.getByLabelText('Search For Your Artist Or Paste A Spotify Link');

const typeQuery = async (canvasElement: HTMLElement, text = 'nova') => {
  const canvas = within(canvasElement);
  await userEvent.type(searchField(canvas), text);
};

/** Loading: the search request has not answered yet. */
export const LoadingSearch: Story = {
  decorators: [withSearch(() => new Promise<Response>(() => {}))],
  play: async ({ canvasElement }) => {
    await typeQuery(canvasElement);
    await expect(
      await within(canvasElement).findByLabelText('Loading')
    ).toBeInTheDocument();
  },
};

/** Empty: the search answered with no matching artist. */
export const EmptyNoMatches: Story = {
  decorators: [withSearch(async () => Response.json([]))],
  play: async ({ canvasElement }) => {
    await typeQuery(canvasElement);
    await expect(
      within(canvasElement).queryByTestId(/onboarding-dsp-result-/)
    ).toBeNull();
  },
};

/** Error: the search route answered with a server error. */
export const ErrorSearchFailed: Story = {
  decorators: [
    withSearch(async () =>
      Response.json(
        { error: 'Search is unavailable right now.' },
        { status: 500 }
      )
    ),
  ],
  play: async ({ canvasElement }) => {
    await typeQuery(canvasElement);
    await expect(
      await within(canvasElement).findByRole('alert')
    ).toHaveTextContent('Search is unavailable right now.');
  },
};

/** Partial: one result carries no image, followers or claim badge. */
export const PartialResult: Story = {
  decorators: [
    withSearch(async () =>
      Response.json([artist('bare-result', 'Bare Result')])
    ),
  ],
  play: async ({ canvasElement }) => {
    await typeQuery(canvasElement);
    await expect(
      await within(canvasElement).findByTestId(
        'onboarding-dsp-result-bare-result'
      )
    ).toBeInTheDocument();
  },
};

/** Long content: a long artist name in the result row. */
export const LongContentArtistName: Story = {
  decorators: [
    withSearch(async () =>
      Response.json([
        artist(
          'long-name',
          'The Extraordinarily Long Named Collective of the Northern Lights'
        ),
      ])
    ),
  ],
  play: async ({ canvasElement }) => {
    await typeQuery(canvasElement);
    await expect(
      await within(canvasElement).findByTestId(
        'onboarding-dsp-result-long-name'
      )
    ).toBeInTheDocument();
  },
};

/** Offline: the search request never reaches the network. */
export const OfflineNetworkFailure: Story = {
  decorators: [
    withSearch(() => Promise.reject(new TypeError('Failed to fetch'))),
  ],
  play: async ({ canvasElement }) => {
    await typeQuery(canvasElement);
    await expect(
      await within(canvasElement).findByRole('alert')
    ).toBeInTheDocument();
  },
};

/**
 * Permission denied: a result already claimed by another Jovie artist. The
 * listing badge is the surface's only entitlement signal, so it renders here.
 */
export const PermissionDeniedClaimedListing: Story = {
  decorators: [
    withSearch(async () =>
      Response.json([
        artist('claimed-listing', 'Claimed Sound', { isClaimed: true }),
      ])
    ),
  ],
  play: async ({ canvasElement }) => {
    await typeQuery(canvasElement);
    await expect(
      await within(canvasElement).findByTestId('listing-badge')
    ).toBeInTheDocument();
  },
};

/** Rtl: the step mirrors under a right-to-left document. */
export const RtlSearch: Story = {
  decorators: [
    withSearch(async () => Response.json(results)),
    function RtlDecorator(Story) {
      return (
        <div dir='rtl' lang='ar'>
          <Story />
        </div>
      );
    },
  ],
  play: async ({ canvasElement }) => {
    await typeQuery(canvasElement, 'نجمة');
    await expect(
      await within(canvasElement).findByTestId(
        'onboarding-dsp-result-nova-crown'
      )
    ).toBeInTheDocument();
  },
};

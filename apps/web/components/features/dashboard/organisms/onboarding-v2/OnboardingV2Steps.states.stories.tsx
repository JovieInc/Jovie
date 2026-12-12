import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import type { SpotifyArtistResult } from '@/lib/queries';
import { createStepContext } from './fixtures/onboardingV2StepContext';
import {
  OnboardingV2SpotifySearchField,
  OnboardingV2StepContent,
} from './OnboardingV2Steps';

const withFrame: Decorator = function StepFrameDecorator(Story) {
  return (
    <div className='w-full max-w-2xl bg-page p-8 text-primary-token'>
      <Story />
    </div>
  );
};

const artists: SpotifyArtistResult[] = [
  {
    id: 'nova-crown',
    name: 'Nova Crown',
    followers: 128_400,
    popularity: 80,
    url: 'https://open.spotify.com/artist/nova-crown',
  },
  {
    id: 'velvet-route',
    name: 'Velvet Route',
    followers: 4_210,
    popularity: 60,
    url: 'https://open.spotify.com/artist/velvet-route',
  },
];

// `submit` is a nested slice of the step context, so a connecting state has to
// be layered on rather than passed as a flat override.
function withConnecting(
  ctx: ReturnType<typeof createStepContext>
): ReturnType<typeof createStepContext> {
  return { ...ctx, submit: { ...ctx.submit, isConnecting: true } };
}

const meta = {
  title: 'Features/Dashboard/Onboarding/OnboardingV2Steps/States',
  component: OnboardingV2StepContent,
  parameters: { layout: 'centered' },
  decorators: [withFrame],
  args: { ctx: createStepContext({ currentStep: 'spotify' }) },
} satisfies Meta<typeof OnboardingV2StepContent>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Loading: the Spotify import is running in the background. */
export const LoadingImport: Story = {
  args: {
    ctx: withConnecting(createStepContext({ currentStep: 'artist-confirm' })),
  },
};

/** Empty: the search field with no results yet. */
export const EmptySearch: Story = {
  args: {
    ctx: createStepContext({ currentStep: 'spotify', artistResults: [] }),
  },
};

/** Error: the Spotify import failed and the step offers a retry. */
export const ErrorImportFailed: Story = {
  args: {
    ctx: createStepContext({
      currentStep: 'artist-confirm',
      discoveryError: 'The Spotify import failed. Try connecting again.',
    }),
  },
};

/** Partial: a result with no followers and no artwork. */
export const PartialSearchResult: Story = {
  render: () => (
    <OnboardingV2SpotifySearchField
      isLoading={false}
      onInput={() => {}}
      onSelectArtist={() => {}}
      results={[
        {
          id: 'bare',
          name: 'Bare Result',
          url: 'https://open.spotify.com/artist/bare',
        } as SpotifyArtistResult,
      ]}
      value='bare'
    />
  ),
};

/** Long content: a long artist name and follower count in the results. */
export const LongContentArtistName: Story = {
  args: {
    ctx: createStepContext({
      currentStep: 'spotify',
      searchInput: 'northern',
      artistResults: artists.map(artist => ({
        ...artist,
        name: 'The Extraordinarily Long Named Collective of the Northern Lights',
      })),
    }),
  },
};

/** Offline: the step reports that music services were unreachable. */
export const OfflineConnectionFailure: Story = {
  args: {
    ctx: createStepContext({
      currentStep: 'spotify',
      discoveryError:
        'We could not reach Spotify. Check your connection and try again.',
    }),
  },
};

/**
 * Permission denied: a result already claimed by another Jovie artist shows
 * the listing badge instead of the selection arrow.
 */
export const PermissionDeniedClaimedListing: Story = {
  args: {
    ctx: createStepContext({
      currentStep: 'spotify',
      searchInput: 'nova',
      artistResults: artists.map(artist => ({
        ...artist,
        isClaimed: artist.id === 'nova-crown',
      })),
    }),
  },
};

/** Rtl: the step and its search results mirror. */
export const RtlSearch: Story = {
  args: {
    ctx: createStepContext({
      currentStep: 'spotify',
      searchInput: 'نجمة',
      artistResults: artists,
    }),
  },
  decorators: [
    function RtlDecorator(Story) {
      return (
        <div dir='rtl' lang='ar'>
          <Story />
        </div>
      );
    },
  ],
};

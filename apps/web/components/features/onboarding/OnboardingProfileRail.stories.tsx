import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import '@/styles/system-b-app.css';
import {
  advanceOnboardingProfileDraft,
  emptyOnboardingProfileDraft,
} from '@/lib/onboarding/profile-draft';
import {
  EMPTY_ONBOARDING_PROFILE_BUILDER_STATE,
  type OnboardingProfileBuilderState,
  OnboardingProfileRail,
} from './OnboardingProfileRail';

const CONFIRMED_ARTIST_STATE: OnboardingProfileBuilderState = {
  artist: {
    id: 'artist-1',
    name: 'Test Artist',
    url: 'https://open.spotify.com/artist/artist-1',
    imageUrl: 'https://i.scdn.co/image/test',
    followers: 12_300,
    genres: ['progressive house'],
  },
  artistConfirmed: true,
  handleConfirmed: false,
  handle: 'testartist',
  socialLinks: [],
};

const meta = {
  title: 'Features/Onboarding/OnboardingProfileRail',
  component: OnboardingProfileRail,
  parameters: {
    layout: 'centered',
  },
} satisfies Meta<typeof OnboardingProfileRail>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    state: EMPTY_ONBOARDING_PROFILE_BUILDER_STATE,
  },
  // JOV-12045: the side rail's height chain is definite now (the preview
  // fits the rail at rest), so the story mounts it in a fixed-height
  // surface like the other side stories.
  render: () => (
    <div style={{ height: 692, width: 380 }}>
      <OnboardingProfileRail state={EMPTY_ONBOARDING_PROFILE_BUILDER_STATE} />
    </div>
  ),
};

// The clearance stories need a real release: with streaming destinations
// alone the home rail shows no featured card and no Listen now (#23966).
const CATALOG_ARTIST_STATE: OnboardingProfileBuilderState = {
  ...CONFIRMED_ARTIST_STATE,
  artist: {
    ...(CONFIRMED_ARTIST_STATE.artist as NonNullable<
      OnboardingProfileBuilderState['artist']
    >),
    catalog: {
      total: 22,
      releases: [
        {
          id: 'release-new',
          title: 'Newest Single',
          releaseType: 'single',
          releaseDate: '2026-08-14',
          artworkUrl: null,
          spotifyUrl: 'https://open.spotify.com/album/releasenew',
        },
        {
          id: 'release-album',
          title: 'Debut Album',
          releaseType: 'album',
          releaseDate: '2025-10-01',
          artworkUrl: null,
          spotifyUrl: 'https://open.spotify.com/album/releasealbum',
        },
      ],
    },
  },
};

/**
 * Golden-path desktop rail with the app shell's vertical inset. Keep the
 * fixture constrained by the viewport so short windows exercise scrolling.
 */
export const SideClearance: Story = {
  args: {
    placement: 'side',
    state: CATALOG_ARTIST_STATE,
  },
  render: () => (
    <div
      data-testid='onboarding-rail-clearance-fixture'
      style={{ height: 'calc(100dvh - 28px)', width: '23.75rem' }}
    >
      <OnboardingProfileRail placement='side' state={CATALOG_ARTIST_STATE} />
    </div>
  ),
};

/**
 * JOV-9758: the matched artist's real catalog renders on the preview before
 * any pricing step (latest release on the home rail).
 */
export const WithRealCatalog: Story = {
  args: {
    placement: 'side',
    state: CATALOG_ARTIST_STATE,
  },
  render: () => (
    <div style={{ height: 692, width: 380 }}>
      <OnboardingProfileRail placement='side' state={CATALOG_ARTIST_STATE} />
    </div>
  ),
};

/** Inline content also serves a compact rail when desktop text is enlarged. */
export const InlineClearance: Story = {
  args: {
    placement: 'inline',
    state: CATALOG_ARTIST_STATE,
  },
  parameters: { layout: 'fullscreen', chromatic: { viewports: [390, 1440] } },
  render: () => (
    <div
      data-testid='onboarding-rail-clearance-fixture'
      style={{ maxWidth: 390, width: '100%' }}
    >
      <OnboardingProfileRail placement='inline' state={CATALOG_ARTIST_STATE} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const rail = canvas.getByTestId('onboarding-profile-rail-inline');
    const phone = canvas.getByTestId('onboarding-phone-preview');
    await expect(phone.getBoundingClientRect().width).toBeGreaterThan(
      rail.getBoundingClientRect().width * 0.9
    );
    const title = canvas.getByText('Newest Single', { exact: true });
    await expect(title.scrollWidth).toBeLessThanOrEqual(title.clientWidth + 1);
    const listen = canvas.getByRole('link', { name: 'Listen now' });
    listen.scrollIntoView({ block: 'nearest' });
    await expect(listen).toBeVisible();
  },
};

const founderDraft = advanceOnboardingProfileDraft(
  emptyOnboardingProfileDraft(),
  {
    id: 'founder-story',
    text: 'I am a founder. https://company.example I want qualified buyer contact',
  }
);
if (founderDraft.selectedSource) {
  founderDraft.selectedSource.status = 'available';
  founderDraft.selectedSource.title = 'Acme product';
}

export const FounderDraft: Story = {
  args: {
    placement: 'inline',
    state: {
      ...EMPTY_ONBOARDING_PROFILE_BUILDER_STATE,
      handle: 'acme',
      profileDraft: founderDraft,
    },
  },
  render: args => (
    <>
      <OnboardingProfileRail {...args} placement='inline' />
      <div className='h-170 w-96 max-lg:hidden'>
        <OnboardingProfileRail {...args} placement='side' />
      </div>
    </>
  ),
};

export const UnavailableFounderSource: Story = {
  args: {
    placement: 'inline',
    state: {
      ...EMPTY_ONBOARDING_PROFILE_BUILDER_STATE,
      profileDraft: {
        ...founderDraft,
        selectedSource: founderDraft.selectedSource
          ? {
              ...founderDraft.selectedSource,
              status: 'unavailable',
              title: null,
            }
          : null,
      },
    },
  },
};

const SIDE_FRAME = { height: 692, width: 380 } as const;

export const EmptyRail: Story = {
  args: {
    state: EMPTY_ONBOARDING_PROFILE_BUILDER_STATE,
  },
  render: args => (
    <div style={SIDE_FRAME}>
      <OnboardingProfileRail {...args} />
    </div>
  ),
};

export const ErrorUnavailableSource: Story = {
  args: UnavailableFounderSource.args,
};

export const PartialArtistNoImage: Story = {
  args: {
    state: {
      ...CONFIRMED_ARTIST_STATE,
      artist: {
        ...(CONFIRMED_ARTIST_STATE.artist as NonNullable<
          OnboardingProfileBuilderState['artist']
        >),
        imageUrl: null,
        followers: null,
        genres: [],
      },
    },
  },
  render: args => (
    <div style={SIDE_FRAME}>
      <OnboardingProfileRail {...args} />
    </div>
  ),
};

export const LongArtistName: Story = {
  args: {
    state: {
      ...CONFIRMED_ARTIST_STATE,
      artist: {
        ...(CONFIRMED_ARTIST_STATE.artist as NonNullable<
          OnboardingProfileBuilderState['artist']
        >),
        name: 'The Extraordinarily Long Named Midnight Orchestra Collective',
      },
      handle: 'theextraordinarilylongnamedmidnightorchestra',
    },
  },
  render: args => (
    <div style={SIDE_FRAME}>
      <OnboardingProfileRail {...args} />
    </div>
  ),
};

export const RtlArtist: Story = {
  args: {
    state: {
      ...CONFIRMED_ARTIST_STATE,
      artist: {
        ...(CONFIRMED_ARTIST_STATE.artist as NonNullable<
          OnboardingProfileBuilderState['artist']
        >),
        name: 'فرقة منتصف الليل',
      },
    },
  },
  render: args => (
    <div dir='rtl' lang='ar' style={SIDE_FRAME}>
      <OnboardingProfileRail {...args} />
    </div>
  ),
};

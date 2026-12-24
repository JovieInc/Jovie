import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import {
  PROFILE_STORY_ARTIST,
  PROFILE_STORY_CONTENT_PREFS,
  profileStoryNoop,
} from '../profile-story-fixture';
import { ProfileDesktopSurface } from './ProfileDesktopSurface';

/**
 * Rendered states of the public desktop profile surface. The default stories
 * live in ProfileDesktopSurface.stories.tsx. Chat and the release calendar are
 * founder-locked and untouched here; every state is the same surface with
 * different data.
 */
const SurfaceFrame: Decorator = function SurfaceFrame(Story) {
  return (
    <div className='min-h-dvh bg-base p-6'>
      <Story />
    </div>
  );
};

const RtlFrame: Decorator = function RtlFrame(Story) {
  return (
    <div dir='rtl' lang='ar' className='min-h-dvh bg-base p-6'>
      <Story />
    </div>
  );
};

const meta: Meta<typeof ProfileDesktopSurface> = {
  title: 'Profile/ProfileDesktopSurface/States',
  component: ProfileDesktopSurface,
  parameters: { layout: 'fullscreen' },
  args: {
    artist: PROFILE_STORY_ARTIST,
    socialLinks: [],
    contacts: [],
    drawerOpen: false,
    drawerView: 'menu',
    onDrawerOpenChange: profileStoryNoop,
    onDrawerViewChange: profileStoryNoop,
    onOpenMenu: profileStoryNoop,
    onPlayClick: profileStoryNoop,
    onBack: profileStoryNoop,
    profileHref: '/timwhite',
    contentPrefs: PROFILE_STORY_CONTENT_PREFS,
  },
  decorators: [SurfaceFrame],
};

export default meta;
type Story = StoryObj<typeof ProfileDesktopSurface>;

/**
 * Nothing published yet: no release, no tour dates, no contacts and no
 * listening destinations.
 */
export const EmptySurface: Story = {
  args: {
    artist: {
      ...PROFILE_STORY_ARTIST,
      tagline: undefined,
      image_url: undefined,
    },
    latestRelease: null,
    releases: [],
    tourDates: [],
    activeMode: 'about',
  },
};

/** The catalog request failed, so the surface reports it instead of blanks. */
export const ErrorCatalogFailed: Story = {
  args: {
    latestRelease: null,
    releases: [],
    catalogLoadFailed: true,
    activeMode: 'listen',
  },
};

/** Only the artist identity is published; every optional section is empty. */
export const PartialSurface: Story = {
  args: {
    latestRelease: null,
    releases: [],
    tourDates: [],
    creditSegments: [],
    photoDownloadSizes: [],
    activeMode: 'profile',
  },
};

/** A real wide banner fills the hero above the circular portrait (JOV-17937). */
export const WideBanner: Story = {
  args: {
    activeMode: 'profile',
    banner: {
      url: '/images/mock-profile/banner-wide.webp',
      width: 2400,
      height: 800,
    },
  },
};

/** A long artist name and release title wrap the bounded caption. */
export const LongContentSurface: Story = {
  args: {
    artist: {
      ...PROFILE_STORY_ARTIST,
      name: 'The Midnight Society Of After-Hours Romantic Producers',
      tagline:
        'Producer, songwriter, and after-hours romantic who has spent fifteen years building records in borrowed studios, late-night sessions and tour buses across three continents.',
    },
    latestRelease: {
      title: 'The Deep End (After-Hours Extended Club Mix)',
      slug: 'the-deep-end-club-mix',
      artworkUrl: '/images/avatars/tim-white.jpg',
      releaseDate: '2026-08-01T00:00:00.000Z',
      releaseType: 'single',
    },
    profileSettings: { showOldReleases: true },
  },
};

function portraitCaptionFixture(imageUrl: string): Story {
  return {
    args: {
      artist: {
        ...PROFILE_STORY_ARTIST,
        name: 'Midnight Radio',
        image_url: imageUrl,
      },
      activeMode: 'profile',
      allowFanCapture: false,
      latestRelease: {
        title: 'After the Signal',
        slug: 'after-the-signal',
        artworkUrl: imageUrl,
        releaseDate: '2026-01-01T00:00:00.000Z',
        releaseType: 'single',
      },
      profileSettings: { showOldReleases: true },
      socialLinks: [
        {
          id: 'instagram-fixture',
          artist_id: PROFILE_STORY_ARTIST.id,
          platform: 'instagram',
          url: 'https://www.instagram.com/midnightradio',
          clicks: 0,
          created_at: '2026-01-01T00:00:00.000Z',
        },
      ],
    },
  };
}

export const BrightPortrait = portraitCaptionFixture(
  new URL(
    '../../../../assets/storybook/profile-portrait-caption/bright.png',
    import.meta.url
  ).pathname
);

export const DarkPortrait = portraitCaptionFixture(
  new URL(
    '../../../../assets/storybook/profile-portrait-caption/dark.png',
    import.meta.url
  ).pathname
);

export const MixedPortrait = portraitCaptionFixture(
  new URL(
    '../../../../assets/storybook/profile-portrait-caption/mixed.png',
    import.meta.url
  ).pathname
);

/** Right-to-left layout mirrors the chrome and copy inside the same cover. */
export const RtlOverflow: Story = {
  args: {
    latestRelease: {
      title: 'الإصدار الجديد',
      slug: 'new-release',
      artworkUrl: '/images/avatars/tim-white.jpg',
      releaseDate: '2026-08-01T00:00:00.000Z',
      releaseType: 'single',
    },
  },
  decorators: [RtlFrame],
};

import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ProfileHomeRail } from './ProfileHomeRail';
import { PROFILE_STORY_ARTIST } from './profile-story-fixture';

const meta: Meta<typeof ProfileHomeRail> = {
  title: 'Profile/ProfileHomeRail',
  component: ProfileHomeRail,
  parameters: {
    layout: 'fullscreen',
    jovie: {
      uncoveredProps: [
        'captureEnabled',
        'previewActionLabel',
        'profilePacAssignment',
        'viewerLocation',
        'resolveNearbyTour',
        'merchCards',
        'releases',
        'hasTip',
        'pacArtPriority',
        // Wired by ProfileCompactSurface to the next tab's list (JOV-17936).
        'renderTrailing',
      ],
    },
  },
  args: {
    artist: PROFILE_STORY_ARTIST,
    latestRelease: {
      title: 'Never Say A Word',
      slug: 'never-say-a-word',
      artworkUrl: '/images/avatars/tim-white.jpg',
      releaseDate: '2026-08-01T00:00:00.000Z',
      releaseType: 'single',
    },
    profileSettings: { showOldReleases: true },
    tourDates: [],
    hasPlayableDestinations: true,
    renderMode: 'preview',
    isSubscribed: false,
  },
  decorators: [
    Story => (
      <div className='bg-base p-6'>
        <Story />
      </div>
    ),
  ],
};

export default meta;

export const FeaturedShelf: StoryObj<typeof ProfileHomeRail> = {};

export const Subscribed: StoryObj<typeof ProfileHomeRail> = {
  args: {
    isSubscribed: true,
  },
};

/** Empty: no release, so no shelf renders (only the screen-reader heading). */
export const EmptyNoCardSubject: StoryObj<typeof ProfileHomeRail> = {
  args: { latestRelease: null, hasPlayableDestinations: false },
};

/** Partial: the release has no artwork, so the shelf drops the square. */
export const PartialNoArtwork: StoryObj<typeof ProfileHomeRail> = {
  args: {
    latestRelease: {
      title: 'Never Say A Word',
      slug: 'never-say-a-word',
      artworkUrl: null,
      releaseDate: '2026-08-01T00:00:00.000Z',
      releaseType: 'single',
    },
  },
};

/** Long content: a long release title wraps beside the cover. */
export const LongReleaseTitle: StoryObj<typeof ProfileHomeRail> = {
  args: {
    latestRelease: {
      title:
        'Never Say A Word (Extended Midnight Radio Orchestra Remix featuring Friends)',
      slug: 'never-say-a-word-extended',
      artworkUrl: '/images/avatars/tim-white.jpg',
      releaseDate: '2026-08-01T00:00:00.000Z',
      releaseType: 'single',
    },
  },
};

/** RTL: the featured shelf mirrors under a right-to-left document. */
export const RtlFeaturedShelf: StoryObj<typeof ProfileHomeRail> = {
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
  ],
};

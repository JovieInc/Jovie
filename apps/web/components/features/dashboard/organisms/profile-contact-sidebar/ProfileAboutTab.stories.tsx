import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { PressPhoto } from '@/types/press-photos';
import { ProfileAboutTab } from './ProfileAboutTab';

const draftPhoto: PressPhoto = {
  id: 'draft-1',
  blobUrl: 'https://example.com/press-draft.jpg',
  smallUrl: 'https://example.com/press-draft-sm.jpg',
  mediumUrl: null,
  largeUrl: null,
  originalFilename: 'imported.jpg',
  width: 800,
  height: 1000,
  status: 'draft',
  sourcePlatform: 'spotify',
  sortOrder: 0,
};

const readyPhoto: PressPhoto = {
  ...draftPhoto,
  id: 'ready-1',
  status: 'ready',
  sourcePlatform: null,
  originalFilename: 'cover.jpg',
};

const failedPhoto: PressPhoto = {
  ...draftPhoto,
  id: 'failed-1',
  status: 'failed',
  sourcePlatform: 'apple_music',
  originalFilename: 'failed.jpg',
};

const meta = {
  title: 'Features/Dashboard/Organisms/ProfileContactSidebar/ProfileAboutTab',
  component: ProfileAboutTab,
  parameters: {
    layout: 'centered',
  },
  decorators: [
    Story => (
      <div className='w-80'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ProfileAboutTab>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    bio: 'Independent artist writing pop songs about growing up.',
    genres: ['pop', 'indie'],
    location: 'Los Angeles, CA',
    hometown: 'Austin, TX',
    activeSinceYear: 2019,
    allowPhotoDownloads: true,
    showOldReleases: true,
    pressPhotos: [readyPhoto],
    onBioChange: () => undefined,
    onLocationChange: () => undefined,
    onHometownChange: () => undefined,
    onGenresChange: () => undefined,
    onPressPhotoUpload: async () => readyPhoto,
    onPressPhotoDelete: async () => undefined,
    onPressPhotoApprove: async () => undefined,
  },
};

/** No bio, genres, places, or press photos — editable empty face. */
export const Empty: Story = {
  args: {
    bio: null,
    genres: null,
    location: null,
    hometown: null,
    activeSinceYear: null,
    allowPhotoDownloads: false,
    showOldReleases: false,
    pressPhotos: [],
    onBioChange: () => undefined,
    onLocationChange: () => undefined,
    onHometownChange: () => undefined,
    onGenresChange: () => undefined,
    onPressPhotoUpload: async () => readyPhoto,
  },
};

/** No bio yet: the sentence the page shows, built from the artist's songs. */
export const BioFromSongs: Story = {
  args: {
    ...Empty.args,
    songBio:
      'Low Harbour’s records include Tin Weather, Night Bus Home and the 2026 single Paper Boats with Ada Moss.',
  },
};

/** Failed press-photo status face (other-status section). */
export const ErrorFailedPressPhoto: Story = {
  args: {
    ...Default.args,
    pressPhotos: [failedPhoto],
    onPressPhotoUpload: async () => {
      throw new Error('Upload failed. Please try again.');
    },
  },
};

/** Sparse editable profile with only location filled. */
export const Partial: Story = {
  args: {
    bio: null,
    genres: ['pop'],
    location: 'Los Angeles, CA',
    hometown: null,
    activeSinceYear: null,
    allowPhotoDownloads: true,
    showOldReleases: false,
    pressPhotos: [draftPhoto],
    onBioChange: () => undefined,
    onLocationChange: () => undefined,
    onHometownChange: () => undefined,
    onGenresChange: () => undefined,
    onPressPhotoDelete: async () => undefined,
    onPressPhotoApprove: async () => undefined,
  },
};

/** Narrow frame so a long bio and genre list wrap. */
export const LongContent: Story = {
  args: {
    ...Default.args,
    bio: 'An extremely long bio that wraps across many lines while describing tours, collaborators, influences, and the slow craft of writing songs that still feel honest after a hundred late nights in rented rooms.',
    genres: [
      'alternative-rnb',
      'experimental-pop',
      'left-field-electronic',
      'neo-soul-revival',
      'bedroom-hyperpop',
    ],
    location: 'São Paulo, State of São Paulo, Brazil',
    hometown: 'Rio de Janeiro, State of Rio de Janeiro, Brazil',
  },
  decorators: [
    Story => (
      <div className='w-56'>
        <Story />
      </div>
    ),
  ],
};

/** RTL overflow frame for the about tab. */
export const Rtl: Story = {
  args: {
    ...LongContent.args,
  },
  decorators: [
    Story => (
      <div dir='rtl' className='w-64'>
        <Story />
      </div>
    ),
  ],
};

export const EditableSettings: Story = {
  args: {
    ...Default.args,
    settingsActions: {
      onAllowPhotoDownloadsChange: async () => {},
      onShowOldReleasesChange: async () => {},
    },
  },
};

export const UnpublishedPressPhoto: Story = {
  args: {
    ...Default.args,
    pressPhotos: [
      {
        id: 'imported-portrait',
        blobUrl: '/images/avatars/tim-white.jpg',
        smallUrl: null,
        mediumUrl: null,
        largeUrl: null,
        originalFilename: 'Tim White portrait',
        width: 800,
        height: 1000,
        status: 'draft',
        sourcePlatform: 'spotify',
        sortOrder: 0,
      },
    ],
    onPressPhotoDelete: async () => {},
    onPressPhotoApprove: undefined,
  },
};

import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { DEFAULT_PROFILE_PAC_ASSIGNMENT } from '@/lib/flags/profile-pac';
import { PROFILE_STORY_ARTIST } from '../profile-story-fixture';
import { ProfilePacCard } from './ProfilePacCard';

const meta = {
  title: 'Profile/ProfilePacCard/States',
  component: ProfilePacCard,
  parameters: { layout: 'centered' },
  args: {
    artist: PROFILE_STORY_ARTIST,
    assignment: DEFAULT_PROFILE_PAC_ASSIGNMENT,
    layout: 'profile-landscape',
    renderMode: 'preview',
    captureEnabled: false,
    release: {
      title: 'Never Say A Word',
      slug: 'never-say-a-word',
      artworkUrl: '/art.jpg',
      previewUrl: '/preview.mp3',
    },
  },
} satisfies Meta<typeof ProfilePacCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Loading: the capture request is in flight for this visitor session. */
export const LoadingSubmitting: Story = {
  args: {
    initialState: 'submitting',
    captureEnabled: true,
    renderMode: 'interactive',
  },
};

/** Empty: no listen, merch, tip or show inventory to lead with. */
export const EmptyNoInventory: Story = {
  args: {
    artist: PROFILE_STORY_ARTIST,
    release: undefined,
    captureEnabled: false,
    hasPlayableDestinations: false,
  },
};

/** Error: the last capture attempt failed; the card offers a retry. */
export const ErrorSubmitFailed: Story = {
  args: {
    initialState: 'error',
    captureEnabled: true,
    renderMode: 'interactive',
  },
};

/** Partial: a release without artwork or a preview URL. */
export const PartialReleaseNoArt: Story = {
  args: {
    release: {
      title: 'Never Say A Word',
      slug: 'never-say-a-word',
      artworkUrl: null,
      previewUrl: null,
    },
  },
};

/** Long content: a long release title in the card rail. */
export const LongContentReleaseTitle: Story = {
  args: {
    release: {
      title:
        'Never Say A Word (Anniversary Deluxe Edition With The Unreleased Session Tapes)',
      slug: 'never-say-a-word',
      artworkUrl: '/art.jpg',
      previewUrl: '/preview.mp3',
    },
  },
};

/** Offline: a failed capture leaves the same retry state on the card. */
export const OfflineSubmitFailed: Story = {
  args: {
    initialState: 'error',
    captureEnabled: true,
    renderMode: 'interactive',
  },
};

/** Rtl: the card mirrors under a right-to-left document. */
export const RtlArabic: Story = {
  args: {
    release: {
      title: 'لا تقل كلمة',
      slug: 'never-say-a-word',
      artworkUrl: '/art.jpg',
      previewUrl: '/preview.mp3',
    },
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

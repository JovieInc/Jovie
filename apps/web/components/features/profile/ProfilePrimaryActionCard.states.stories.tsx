import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { ProfilePrimaryActionCard } from './ProfilePrimaryActionCard';
import { PROFILE_STORY_ARTIST } from './profile-story-fixture';

/**
 * Rendered states of the profile primary-action card. The default stories live
 * in ProfilePrimaryActionCard.stories.tsx. The card renders nothing when no
 * action state is eligible; that is its empty state, kept as a labeled frame so
 * the slot is visible in review.
 */
const PanelFrame: Decorator = function PanelFrame(Story) {
  return (
    <div className='bg-page p-6'>
      <div className='w-80'>
        <Story />
      </div>
    </div>
  );
};

const RtlFrame: Decorator = function RtlFrame(Story) {
  return (
    <div dir='rtl' lang='ar' className='bg-page p-6'>
      <div className='w-80'>
        <Story />
      </div>
    </div>
  );
};

const meta: Meta<typeof ProfilePrimaryActionCard> = {
  title: 'Profile/ProfilePrimaryActionCard/States',
  component: ProfilePrimaryActionCard,
  parameters: { layout: 'centered' },
  args: {
    artist: PROFILE_STORY_ARTIST,
    hasPlayableDestinations: true,
    latestRelease: {
      title: 'Never Say A Word',
      slug: 'never-say-a-word',
      artworkUrl: '/images/avatars/tim-white.jpg',
      releaseDate: '2026-08-01T00:00:00.000Z',
      releaseType: 'single',
    },
  },
  decorators: [PanelFrame],
};

export default meta;
type Story = StoryObj<typeof ProfilePrimaryActionCard>;

/** No eligible release, tour date or playlist: the card renders nothing. */
export const EmptySlot: Story = {
  args: {
    latestRelease: null,
    tourDates: [],
    hasPlayableDestinations: false,
  },
};

/** A release with no artwork and no collaborator line: only required copy. */
export const PartialRelease: Story = {
  args: {
    latestRelease: {
      title: 'The Deep End',
      slug: 'the-deep-end',
      artworkUrl: null,
      releaseDate: '2026-08-01T00:00:00.000Z',
      releaseType: 'single',
    },
  },
};

/** A long release title and collaborator line wrap inside the showcase card. */
export const LongContentTitle: Story = {
  args: {
    size: 'showcase',
    latestRelease: {
      title: 'The Deep End (After-Hours Extended Club Mix)',
      slug: 'the-deep-end-club-mix',
      artworkUrl: '/images/avatars/tim-white.jpg',
      releaseDate: '2026-08-01T00:00:00.000Z',
      releaseType: 'single',
      metadata: {
        artistNames: ['Tim White', 'Cosmic Gate', 'LYNX', 'Nils Hoffmann'],
      },
    },
  },
};

/** Right-to-left layout mirrors the copy and the action pill. */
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

import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { ProfileHeroCard } from './ProfileHeroCard';
import {
  PROFILE_STORY_ARTIST,
  profileStoryNoop,
} from './profile-story-fixture';

/**
 * Rendered states of the artist hero. The default stories live in
 * ProfileHeroCard.stories.tsx. The hero keeps its art surface untouched in
 * every state (`DESIGN.md` — do not fuck with art); only copy and props vary.
 */
const PageFrame: Decorator = function PageFrame(Story) {
  return (
    <div className='min-h-dvh bg-page'>
      <Story />
    </div>
  );
};

const RtlFrame: Decorator = function RtlFrame(Story) {
  return (
    <div dir='rtl' lang='ar' className='min-h-dvh bg-page'>
      <Story />
    </div>
  );
};

const meta = {
  title: 'Profile/ProfileHeroCard/States',
  component: ProfileHeroCard,
  parameters: { layout: 'fullscreen' },
  args: {
    artist: PROFILE_STORY_ARTIST,
    heroImageUrl: '/images/avatars/tim-white.jpg',
    onPlayClick: profileStoryNoop,
    onBellClick: profileStoryNoop,
    socialLinks: [],
    compact: false,
  },
  decorators: [PageFrame],
} satisfies Meta<typeof ProfileHeroCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** No hero image, no release, no spotlight and no primary action. */
export const EmptyHero: Story = {
  args: {
    heroImageUrl: undefined,
    artist: { ...PROFILE_STORY_ARTIST, image_url: undefined },
    latestRelease: null,
    spotlightLabel: undefined,
    spotlightValue: undefined,
    primaryAction: null,
  },
};

/** The hero image cannot load, so the avatar fallback holds the frame. */
export const ErrorFallbackImage: Story = {
  args: {
    heroImageUrl: '/images/avatars/does-not-exist.jpg',
    artist: { ...PROFILE_STORY_ARTIST, image_url: undefined },
    latestRelease: {
      title: 'Never Say A Word',
      artworkUrl: null,
      releaseDate: '2099-09-04T16:00:00.000Z',
      releaseType: 'single',
    },
  },
};

/** Only some optional hero props are supplied. */
export const PartialHero: Story = {
  args: {
    heroImageUrl: null,
    latestRelease: null,
    spotlightLabel: 'Next show',
    spotlightValue: 'Brooklyn Steel',
    primaryAction: {
      label: 'Get tickets',
      href: '/timwhite/tour',
      external: false,
      onClick: profileStoryNoop,
      ariaLabel: 'Get tickets for Tim White',
    },
    primaryActionKind: 'tickets',
  },
};

/** A long artist name and a long spotlight value wrap the bounded title. */
export const LongContentName: Story = {
  args: {
    artist: {
      ...PROFILE_STORY_ARTIST,
      name: 'The Midnight Society Of After-Hours Romantic Producers',
    },
    spotlightLabel: 'Next show',
    spotlightValue: 'Brooklyn Steel, Warsaw, Berlin, London, Los Angeles',
    primaryAction: {
      label: 'Get tickets',
      href: '/timwhite/tour',
      external: false,
      onClick: profileStoryNoop,
      ariaLabel: 'Get tickets for Tim White',
    },
    primaryActionKind: 'tickets',
  },
};

/** Right-to-left layout: the hero controls and title mirror, the crop stays. */
export const RtlOverflow: Story = {
  args: {
    primaryAction: {
      label: 'Get tickets',
      href: '/timwhite/tour',
      external: false,
      onClick: profileStoryNoop,
      ariaLabel: 'Get tickets for Tim White',
    },
    primaryActionKind: 'tickets',
  },
  decorators: [RtlFrame],
};

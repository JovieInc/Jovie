import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { PreferredDspRedirect } from '@/app/[username]/[slug]/PreferredDspRedirect';
import { ReleaseLandingPage } from '@/app/r/[slug]/ReleaseLandingPage';
import { DemoClientProviders } from '@/components/features/demo/DemoClientProviders';
import { DEMO_PROVIDER_CONFIG } from '@/components/features/demo/mock-release-data';
import { LISTEN_COOKIE } from '@/constants/app';
import { RELEASE_ALERTS_ARTIST } from '@/features/release/ReleaseAlerts.stories';
import { alertsOfferedKey } from '@/lib/notifications/alerts-first';
import { WEB196_RELEASE_ARGS } from './ReleaseLandingPage.stories';

const meta = {
  title: 'Public/Routes/ReleaseSmartLink/States',
  component: ReleaseLandingPage,
  decorators: [
    Story => (
      <DemoClientProviders>
        <Story />
      </DemoClientProviders>
    ),
  ],
  parameters: {
    layout: 'fullscreen',
  },
  args: WEB196_RELEASE_ARGS,
} satisfies Meta<typeof ReleaseLandingPage>;

export default meta;
type Story = StoryObj<typeof meta>;

/** No streaming providers — empty dial with share / profile fallbacks. */
export const Empty: Story = {
  args: {
    ...WEB196_RELEASE_ARGS,
    providers: [],
  },
};

/** Claim banner path that exercises dismiss + storage catch. */
export const ErrorClaimBanner: Story = {
  args: {
    ...WEB196_RELEASE_ARGS,
    claimMenuHref: '/l/abcd2345/claim',
    claimBanner: {
      linkCode: 'abcd2345',
      profileId: 'profile-claim-1',
      username: WEB196_RELEASE_ARGS.artist.handle ?? 'demo',
    },
  },
};

/** Sparse release with no artwork or date and a single featured artist. */
export const Partial: Story = {
  args: {
    ...WEB196_RELEASE_ARGS,
    release: {
      title: WEB196_RELEASE_ARGS.release.title,
      artworkUrl: null,
      releaseDate: null,
    },
    featuredArtists: [{ name: 'Guest Vocalist', handle: null }],
  },
};

/** Long title and multi-artist byline that wrap in a narrow frame. */
export const LongContent: Story = {
  args: {
    ...WEB196_RELEASE_ARGS,
    release: {
      ...WEB196_RELEASE_ARGS.release,
      title:
        'An Extremely Long Release Title That Wraps Across Several Lines On A Phone-Sized Smart Link Shell',
    },
    primaryArtists: [
      {
        name: WEB196_RELEASE_ARGS.artist.name,
        handle: WEB196_RELEASE_ARGS.artist.handle,
      },
      { name: 'Collaborator With A Very Long Stage Name', handle: null },
    ],
    featuredArtists: [
      { name: 'Featured Artist One', handle: 'feat-one' },
      { name: 'Featured Artist Two With Extra Length', handle: null },
    ],
  },
};

/** RTL overflow frame for the hero title and byline. */
export const Rtl: Story = {
  args: {
    ...LongContent.args,
  },
  decorators: [
    Story => (
      <DemoClientProviders>
        <div dir='rtl'>
          <Story />
        </div>
      </DemoClientProviders>
    ),
  ],
};

const WHEEL_SERVICES = [
  ['spotify', 'https://open.spotify.com/album/demo'],
  ['apple_music', 'https://music.apple.com/album/demo'],
  ['youtube_music', 'https://music.youtube.com/playlist?list=demo'],
  ['amazon_music', 'https://music.amazon.com/albums/demo'],
  ['tidal', 'https://tidal.com/album/demo'],
  ['deezer', 'https://www.deezer.com/album/demo'],
  ['soundcloud', 'https://soundcloud.com/demo'],
  ['pandora', 'https://www.pandora.com/demo'],
  ['bandcamp', 'https://demo.bandcamp.com'],
] as const;

function wheelProviders(count: number) {
  return WHEEL_SERVICES.slice(0, count).map(([key, url]) => ({
    key,
    label: DEMO_PROVIDER_CONFIG[key]?.label ?? key,
    accent: DEMO_PROVIDER_CONFIG[key]?.accent ?? '#888888',
    url,
  }));
}

/** Slot wheel, one service: a plain full-width action. */
export const WheelOneService: Story = {
  args: { ...WEB196_RELEASE_ARGS, providers: wheelProviders(1) },
};

/** Slot wheel, two services: the second sits below the first. */
export const WheelTwoServices: Story = {
  args: { ...WEB196_RELEASE_ARGS, providers: wheelProviders(2) },
};

/** Slot wheel, three services: it wraps, so the last sits above the first. */
export const WheelThreeServices: Story = {
  args: { ...WEB196_RELEASE_ARGS, providers: wheelProviders(3) },
};

/** Slot wheel, five services. */
export const WheelFiveServices: Story = {
  args: { ...WEB196_RELEASE_ARGS, providers: wheelProviders(5) },
};

/** Slot wheel, nine services. */
export const WheelNineServices: Story = {
  args: { ...WEB196_RELEASE_ARGS, providers: wheelProviders(9) },
};

/** Slot wheel opening on Pandora, with YouTube Music below and Spotify above. */
export const WheelPandoraToYouTubeMusic: Story = {
  args: {
    ...WEB196_RELEASE_ARGS,
    providers: (['pandora', 'youtube_music', 'spotify'] as const).map(key => {
      const [, url] = WHEEL_SERVICES.find(([service]) => service === key) ?? [
        key,
        '',
      ];
      return {
        key,
        label: DEMO_PROVIDER_CONFIG[key]?.label ?? key,
        accent: DEMO_PROVIDER_CONFIG[key]?.accent ?? '#888888',
        url,
      };
    }),
  },
};

/** /l/[code] keeps the service dial active when the artist has no profile. */
export const LinkWithoutProfile: Story = {
  args: {
    ...WEB196_RELEASE_ARGS,
    artist: {
      name: WEB196_RELEASE_ARGS.artist.name,
      handle: null,
      avatarUrl: null,
    },
    tracking: {
      contentType: 'track',
      contentId: 'abcd2345',
      smartLinkSlug: 'abcd2345',
      smartLinkViewId: 'fcef5e78-9357-4034-b484-5a7a9a16ef44',
    },
    claimMenuHref: '/l/abcd2345/claim',
    claimBanner: null,
  },
};

export const FanClaimMenu: Story = {
  args: {
    ...WEB196_RELEASE_ARGS,
    claimMenuHref: '/l/abcd2345/claim',
    initialMenuOpen: true,
    claimBanner: null,
  },
};

/** The verified destination when a shared recording lives on an album. */
export const ClaimedTrackOnAlbum: Story = {
  args: {
    ...WEB196_RELEASE_ARGS,
    parentRelease: {
      title: 'Glass Coast',
      url: '/jovie-screen-fixture/screen-cert-release',
    },
    primaryArtists: [
      WEB196_RELEASE_ARGS.artist,
      { name: 'Guest Vocalist', handle: null },
    ],
    tracking: {
      ...WEB196_RELEASE_ARGS.tracking,
      contentType: 'track',
    },
    claimBanner: null,
  },
};

/** A claimed artist's released music offers Get Alerts under the wheel. */
export const GetAlerts: Story = {
  args: { ...WEB196_RELEASE_ARGS, alertsArtist: RELEASE_ALERTS_ARTIST },
};

/**
 * A returning fan with a remembered service, never offered alerts by this
 * artist: the page stays, their service is picked, and Listen is one tap.
 */
export const ReturningFanSeesAlertsOnce: Story = {
  args: { ...WEB196_RELEASE_ARGS, alertsArtist: RELEASE_ALERTS_ARTIST },
  beforeEach: () => {
    const forget = () => {
      sessionStorage.clear();
      localStorage.removeItem(alertsOfferedKey(RELEASE_ALERTS_ARTIST.id));
      document.cookie = `${LISTEN_COOKIE}=; path=/; max-age=0`;
    };
    forget();
    document.cookie = `${LISTEN_COOKIE}=apple_music; path=/`;
    return forget;
  },
  render: args => (
    <>
      <PreferredDspRedirect
        providerLinks={args.providers.map(({ key, url }) => ({
          providerId: key,
          url: url ?? '',
        }))}
        artistHandle={args.artist.handle}
        tracking={args.tracking}
        alertsArtistId={RELEASE_ALERTS_ARTIST.id}
      />
      <ReleaseLandingPage {...args} />
    </>
  ),
};

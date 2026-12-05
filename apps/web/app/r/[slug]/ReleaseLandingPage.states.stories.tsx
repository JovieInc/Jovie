import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ReleaseLandingPage } from '@/app/r/[slug]/ReleaseLandingPage';
import { DemoClientProviders } from '@/components/features/demo/DemoClientProviders';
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
    claimBanner: {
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

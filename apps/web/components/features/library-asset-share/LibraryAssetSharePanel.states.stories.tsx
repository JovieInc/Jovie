import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, within } from 'storybook/test';
import type { LibraryReleaseAsset } from '@/app/app/(shell)/library/library-data';
import type { LibraryAssetShareViewModel } from '@/lib/library/asset-share';
import { LibraryAssetSharePanel } from './LibraryAssetSharePanel';

const asset = {
  id: 'r1',
  title: 'Drive',
  artist: 'Example artist',
  artworkUrl: null,
  previewUrl: null,
  videoUrl: null,
  waveformSeed: 17,
  smartLinkPath: '/example/drive',
  releaseDate: null,
  releaseType: 'single',
  status: 'draft',
  approvalStatus: 'draft',
  profileVisibility: 'hidden',
  trackCount: 1,
  providerCount: 0,
  providers: [],
  hasLyrics: false,
  hasArtwork: false,
  hasVideoLinks: false,
  assetKinds: [],
  genres: [],
  spotifyPopularity: null,
  targetPlaylistCount: 0,
  isExplicit: false,
  label: null,
  upc: null,
  distributor: null,
  totalDurationMs: null,
} satisfies LibraryReleaseAsset;

const privateShare = {
  assetId: asset.id,
  visibility: 'private',
  shareSlug: 'drive',
  accessToken: 'story-private',
  shareUrl: 'https://jov.ie/p/story-private',
  tokenRevokedAt: null,
} satisfies LibraryAssetShareViewModel;

type ApiMockGlobal = typeof globalThis & {
  __jovieApiMock?: (request: {
    url: URL;
    init?: RequestInit;
  }) => Response | Promise<Response> | undefined;
};

const meta = {
  title: 'Features/Library/LibraryAssetSharePanel States',
  decorators: [
    function MetaDecorator(Story) {
      return (
        <div className='w-80 max-w-full'>
          <Story />
        </div>
      );
    },
  ],
  component: LibraryAssetSharePanel,
  parameters: { layout: 'centered', shareApi: 'ok' },
  args: {
    asset,
    profileId: 'p1',
    artistHandle: 'example',
    disabled: false,
    initialShare: privateShare,
    onShareChange: fn(),
  },
  // The preview's API hook answers the share endpoints without a backend;
  // `shareApi: 'fail'` makes every share request fail.
  beforeEach: ({ parameters }) => {
    const target = globalThis as ApiMockGlobal;
    const previous = target.__jovieApiMock;
    target.__jovieApiMock = request => {
      if (request.url.pathname.startsWith('/api/library/asset-share')) {
        if (parameters.shareApi === 'pending')
          return new Promise<Response>(() => {});
        return parameters.shareApi === 'fail'
          ? new Response(null, { status: 500 })
          : Response.json({ share: privateShare });
      }
      return previous?.(request);
    };
    return () => {
      target.__jovieApiMock = previous;
    };
  },
} satisfies Meta<typeof LibraryAssetSharePanel>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: no profile context yet, so no link exists and none is requested. */
export const EmptyNoProfile: Story = {
  args: { profileId: null, artistHandle: null, initialShare: null },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent(
      'Select a profile to share'
    );
    await expect(
      canvas.queryByRole('button', { name: 'Copy link' })
    ).toBeNull();
  },
};

/** Error: the row keeps its geometry and offers retry instead of a copy action. */
export const ErrorLinkUnavailable: Story = {
  args: { initialShare: null },
  parameters: { shareApi: 'fail' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByRole('button', { name: 'Retry Share Link' })
    ).toBeEnabled();
    await expect(canvas.getByRole('status')).toHaveTextContent(
      'Could not load link'
    );
    await expect(
      canvas.queryByRole('button', { name: 'Copy link' })
    ).toBeNull();
  },
};

export const PendingLink: Story = {
  args: { initialShare: null },
  parameters: { shareApi: 'pending' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent(
      'Generating link...'
    );
    await expect(
      canvas.queryByRole('button', { name: 'Copy link' })
    ).toBeNull();
  },
};

/** Partial: a stored link without a profile ID keeps its copy action. */
export const PartialNoProfileContext: Story = {
  args: { profileId: null },
};

/** Read-only: a stored bearer link can be copied; mutations need profile context. */
export const ReadOnlyStoredLink: Story = {
  args: { profileId: null, artistHandle: null, onSharePrivately: fn() },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByTestId('library-asset-share-url-r1')
    ).toHaveTextContent('jov.ie/example/drive');
    await expect(
      canvas.getByRole('button', { name: 'Copy link' })
    ).toBeEnabled();
    await expect(
      canvas.queryByRole('button', { name: 'Share link actions for Drive' })
    ).toBeNull();
  },
};

/** Long content: a long release title and share URL. */
export const LongContent: Story = {
  args: {
    asset: {
      ...asset,
      smartLinkPath: '/example/extended-sunrise-mix-with-the-whole-band',
      title:
        'Drive (Extended Sunrise Mix featuring the Whole Band, Live from the Rooftop)',
    },
    initialShare: {
      ...privateShare,
      shareUrl:
        'https://jov.ie/p/story-private-link-for-the-extended-sunrise-mix-with-the-whole-band',
    },
  },
};

/** Rtl: an Arabic release title in a right-to-left document. */
export const Rtl: Story = {
  args: { asset: { ...asset, title: 'القيادة' } },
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

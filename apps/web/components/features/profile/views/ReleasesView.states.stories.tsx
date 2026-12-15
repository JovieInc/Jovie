import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import type { PublicRelease } from '../releases/types';
import { ReleasesView } from './ReleasesView';

/**
 * Rendered states of the profile releases list. The default stories live in
 * ReleasesView.stories.tsx. The list is a dark profile-drawer surface, so every
 * state renders on the dark base it ships on.
 */
const DrawerFrame: Decorator = function DrawerFrame(Story) {
  return (
    <div className='w-full max-w-md bg-base'>
      <Story />
    </div>
  );
};

const RtlFrame: Decorator = function RtlFrame(Story) {
  return (
    <div dir='rtl' lang='ar' className='w-full max-w-md bg-base'>
      <Story />
    </div>
  );
};

const makeRelease = (
  index: number,
  overrides: Partial<PublicRelease> = {}
): PublicRelease => ({
  id: `release-${index}`,
  title: `Release ${index}`,
  slug: `release-${index}`,
  releaseType: 'single',
  releaseDate: `20${10 + (index % 10)}-03-10T00:00:00.000Z`,
  revealDate: null,
  artworkUrl: '/images/avatars/tim-white.jpg',
  artistNames: ['Tim White'],
  ...overrides,
});

const meta = {
  title: 'Profile/ReleasesView/States',
  component: ReleasesView,
  parameters: { layout: 'centered' },
  args: {
    artistId: 'artist-1',
    artistHandle: 'timwhite',
    artistName: 'Tim White',
    releases: [makeRelease(1)],
  },
  decorators: [DrawerFrame],
} satisfies Meta<typeof ReleasesView>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Skeleton rows hold the list height while the catalog loads. */
export const LoadingSkeleton: Story = {
  render: args => (
    <div
      className='space-y-px'
      role='status'
      aria-busy='true'
      data-testid='releases-loading-skeleton'
    >
      {[0, 1, 2].map(row => (
        <div key={row} className='flex min-h-16 items-center gap-3 px-4 py-2.5'>
          <span className='h-11 w-11 shrink-0 animate-pulse rounded-xl bg-on-media/5' />
          <span className='h-3 w-40 animate-pulse rounded-full bg-on-media/5' />
        </div>
      ))}
      <span className='sr-only'>{args.artistName} releases are loading.</span>
    </div>
  ),
};

/** No releases with a slug: the list renders no rows. */
export const EmptyReleases: Story = {
  args: { releases: [] },
};

/** Only some rows carry artwork or a release date. */
export const PartialRows: Story = {
  args: {
    releases: [
      makeRelease(1, { artworkUrl: null }),
      makeRelease(2, { releaseDate: null, releaseType: 'album' }),
    ],
  },
};

/** Long titles, long collaborator lines and many rows. */
export const LongContentList: Story = {
  args: {
    releases: Array.from({ length: 16 }, (_, index) =>
      makeRelease(index, {
        title:
          index % 3 === 0
            ? 'The Deep End (After-Hours Extended Club Mix) [Remastered]'
            : `Release ${index}`,
        artistNames:
          index % 2 === 0
            ? ['Tim White', 'Cosmic Gate', 'LYNX', 'Nils Hoffmann']
            : ['Tim White'],
      })
    ),
  },
};

/** The catalog request failed; the parent owns the retry, the list is empty. */
export const OfflineEmpty: Story = {
  args: {
    releases: [],
  },
  render: args => (
    <div className='space-y-3 px-4 py-5'>
      <p className='text-2xs font-medium text-on-media/30'>
        Releases unavailable offline
      </p>
      <ReleasesView {...args} />
    </div>
  ),
};

/** Right-to-left layout mirrors the rows and keeps the same spacing. */
export const RtlOverflow: Story = {
  args: {
    releases: [
      makeRelease(1, { title: 'الإصدار الجديد' }),
      makeRelease(2, { title: 'Never Say A Word' }),
    ],
  },
  decorators: [RtlFrame],
};

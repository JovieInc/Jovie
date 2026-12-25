import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { PublicRelease } from '../releases/types';
import { ProfileSongRows } from './ProfileSongRows';

const makeRelease = (
  index: number,
  overrides: Partial<PublicRelease> = {}
): PublicRelease => ({
  id: `release-${index}`,
  title: `Release ${index}`,
  slug: `release-${index}`,
  releaseType: 'single',
  releaseDate: `202${index % 6}-03-10T00:00:00.000Z`,
  revealDate: null,
  artworkUrl: null,
  artistNames: ['Ivo Lindqvist'],
  ...overrides,
});

const meta = {
  title: 'Profile/Views/ProfileSongRows',
  component: ProfileSongRows,
  parameters: {
    layout: 'fullscreen',
    themes: { themeOverride: 'dark' },
  },
  args: {
    artistName: 'Ivo Lindqvist',
    artistId: 'demo-profile',
    artistHandle: 'artist',
    releases: [makeRelease(1, { title: 'Night Ferry' })],
  },
  decorators: [
    Story => (
      <div className='bg-base p-6'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ProfileSongRows>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Empty: no slug, so the list renders nothing. */
export const EmptyRows: Story = {
  args: { releases: [makeRelease(1, { slug: '' })] },
};

/** Partial: some rows have no year. */
export const PartialNoYear: Story = {
  args: {
    releases: [
      makeRelease(1, { title: 'Night Ferry' }),
      makeRelease(2, { title: 'Glass Coast', releaseDate: null }),
    ],
  },
};

/** Long content: a long title wraps to two lines and is never cut off. */
export const LongContentTitle: Story = {
  args: {
    releases: [
      makeRelease(1, { title: 'Glass Coast (Harbour Lights Remix)' }),
      makeRelease(2, { title: 'Night Ferry' }),
    ],
  },
};

/** RTL: the year stays on the trailing edge. */
export const RtlOverflow: Story = {
  args: {
    releases: [
      makeRelease(1, { title: 'الإصدار الجديد' }),
      makeRelease(2, { title: 'Night Ferry' }),
    ],
  },
  decorators: [
    Story => (
      <div dir='rtl' lang='ar' className='bg-base p-6'>
        <Story />
      </div>
    ),
  ],
};

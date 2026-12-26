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

function rows(...releases: PublicRelease[]): Story {
  return { args: { releases } };
}

const nightFerry = makeRelease(2, { title: 'Night Ferry' });
export const Default: Story = {};
export const EmptyRows: Story = rows(makeRelease(1, { slug: '' }));
export const PartialNoYear: Story = rows(
  ...meta.args.releases,
  makeRelease(2, { title: 'Glass Coast', releaseDate: null })
);
export const LongContentTitle: Story = rows(
  makeRelease(1, { title: 'Glass Coast (Harbour Lights Remix)' }),
  nightFerry
);
export const RtlOverflow: Story = {
  ...rows(makeRelease(1, { title: 'الإصدار الجديد' }), nightFerry),
  decorators: [
    Story => (
      <div dir='rtl' lang='ar' className='bg-base p-6'>
        <Story />
      </div>
    ),
  ],
};

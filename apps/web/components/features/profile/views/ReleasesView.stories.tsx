import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ReleasesView } from './ReleasesView';

const meta = {
  title: 'Profile/ReleasesView',
  component: ReleasesView,
  parameters: { layout: 'centered' },
  // ReleasesView is a dark-surface profile drawer view (white-on-dark type);
  // give the centered canvas the dark base so axe measures the intended
  // contrast context.
  decorators: [
    Story => (
      <div className='w-full max-w-md bg-base'>
        <Story />
      </div>
    ),
  ],
  args: {
    artistId: 'artist-1',
    artistHandle: 'tim',
    artistName: 'Tim White',
    releases: [
      {
        id: 'release-1',
        title: 'Never Say A Word',
        slug: 'never-say-a-word',
        releaseType: 'single',
        releaseDate: '2026-03-10T00:00:00.000Z',
        revealDate: null,
        artworkUrl: '/art.jpg',
        artistNames: ['Tim White'],
      },
    ],
  },
} satisfies Meta<typeof ReleasesView>;

export default meta;
export const Default: StoryObj<typeof meta> = {};

export const LargeDiscography: StoryObj<typeof meta> = {
  decorators: [
    Story => (
      <div className='h-96 w-full max-w-md overflow-y-auto bg-base'>
        <Story />
      </div>
    ),
  ],
  args: {
    releases: [
      ...Array.from({ length: 7 }, (_, idx) => ({
        id: `rel-2026-${idx}`,
        title: `2026 Release ${idx + 1}`,
        slug: `release-2026-${idx + 1}`,
        releaseType: idx === 0 ? 'ep' : 'single',
        releaseDate: `2026-0${Math.max(1, 7 - idx)}-10T00:00:00.000Z`,
        revealDate: null,
        artworkUrl: '/art.jpg',
        artistNames: ['Tim White'],
      })),
      ...Array.from({ length: 24 }, (_, idx) => ({
        id: `rel-2025-${idx}`,
        title: `2025 Release ${idx + 1}`,
        slug: `release-2025-${idx + 1}`,
        releaseType: idx % 5 === 0 ? 'album' : 'single',
        releaseDate: `2025-${String(Math.max(1, 12 - Math.floor(idx / 2))).padStart(2, '0')}-${String(28 - (idx % 2) * 14).padStart(2, '0')}T00:00:00.000Z`,
        revealDate: null,
        artworkUrl: '/art.jpg',
        artistNames: idx % 3 === 0 ? ['Tim White', 'LYNX'] : ['Tim White'],
      })),
      ...Array.from({ length: 8 }, (_, idx) => ({
        id: `rel-2024-${idx}`,
        title: `2024 Release ${idx + 1}`,
        slug: `release-2024-${idx + 1}`,
        releaseType: 'single',
        releaseDate: `2024-0${Math.max(1, 8 - idx)}-15T00:00:00.000Z`,
        revealDate: null,
        artworkUrl: '/art.jpg',
        artistNames: ['Tim White'],
      })),
    ],
  },
};

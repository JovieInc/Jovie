import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { PROVIDER_CONFIG } from '@/lib/discography/config';
import type { ProviderKey } from '@/lib/discography/types';
import { ReleaseEntityHeader } from './ReleaseSidebarSections';
import type { Release } from './types';

const mockRelease = {
  profileId: 'profile_1',
  slug: 'midnight-drive',
  smartLinkPath: '/midnight-drive',
  status: 'released',
  isExplicit: false,
  id: 'rel_1',
  title: 'Midnight Drive',
  artistNames: ['Example Artist'],
  releaseType: 'single',
  releaseDate: '2026-01-15',
  totalTracks: 1,
  artworkUrl: 'https://placehold.co/400x400',
  providers: [],
} satisfies Release;

const providerConfig = {} as Record<
  ProviderKey,
  { label: string; accent: string }
>;

const meta = {
  title: 'Organisms/ReleaseSidebar/ReleaseSidebarSections',
  component: ReleaseEntityHeader,
  parameters: {
    layout: 'centered',
    jovie: {
      uncoveredProps: ['disabled'],
    },
  },
  args: {
    release: mockRelease,
    artistName: 'Example Artist',
    providerConfig,
    canUploadArtwork: false,
    canRevertArtwork: false,
    onArtworkUpload: undefined,
    onArtworkRevert: undefined,
    allowDownloads: false,
    previewUrl: null,
    isPlaying: false,
    onTogglePreview: () => undefined,
  },
} satisfies Meta<typeof ReleaseEntityHeader>;

export default meta;
type Story = StoryObj<typeof meta>;

export const EntityHeader: Story = {};

/** Passive fixture for the short-viewport keyboard and native-scroll checks. */
export const DspScrollableDetails: Story = {
  parameters: { layout: 'fullscreen' },
  args: {
    providerConfig: PROVIDER_CONFIG,
    release: {
      ...mockRelease,
      artworkUrl: undefined,
      providers: (
        [
          'soundcloud',
          'deezer',
          'amazon_music',
          'bandcamp',
          'pandora',
          'qobuz',
        ] as const
      ).map(key => ({
        key,
        label: PROVIDER_CONFIG[key].label,
        path: key,
        isPrimary: false,
        url: `https://example.com/releases/${key}`,
        source: 'manual',
        updatedAt: '2026-10-27',
      })),
      providerCounts: {
        canonical: 6,
        searchFallback: 0,
        unknown: 0,
        unresolvedProviders: ['tidal'],
      },
    },
  },
};

export const Discovering: Story = {
  args: { release: { ...mockRelease, discoveryPending: true } },
};

import type { LibraryReleaseAsset } from '@/app/app/(shell)/library/library-data';
export function buildAsset(
  overrides: Partial<LibraryReleaseAsset> = {}
): LibraryReleaseAsset {
  return {
    id: 'release-1',
    title: 'Night Ferry',
    artist: 'Ivo Lindqvist',
    artworkUrl: 'https://cdn.example.com/artwork.jpg',
    previewUrl: 'https://cdn.example.com/preview.mp3',
    videoUrl: 'https://cdn.example.com/canvas.mp4',
    waveformSeed: 17,
    smartLinkPath: '/ivo/night-ferry',
    releaseDate: '2026-04-28T00:00:00.000Z',
    releaseType: 'single',
    status: 'released',
    approvalStatus: 'draft',
    profileVisibility: 'visible',
    lifecycleStatus: 'active',
    trackCount: 1,
    providerCount: 0,
    providers: [],
    hasLyrics: false,
    hasArtwork: true,
    hasVideoLinks: true,
    assetKinds: ['artwork', 'preview', 'video'],
    genres: [],
    spotifyPopularity: null,
    targetPlaylistCount: 0,
    isExplicit: false,
    label: null,
    upc: '198391373428',
    primaryIsrc: 'US-ABC-26-00001',
    distributor: null,
    totalDurationMs: null,
    share: {
      assetId: 'release-1',
      visibility: 'private',
      shareSlug: 'night-ferry',
      accessToken: 'token-1',
      shareUrl: 'https://jov.ie/share/release-1',
      tokenRevokedAt: null,
    },
    ...overrides,
  };
}

export const releaseFileActions = [
  { id: 'documents', label: 'Documents' },
  { id: 'new-document', label: 'New Document' },
  { id: 'import-thematic', label: 'Import Thematic CSV' },
  { id: 'view-files', label: 'Files' },
] as const;

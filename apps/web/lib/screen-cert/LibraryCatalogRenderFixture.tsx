'use client';

import '@/styles/system-b-app.css';
import type { LibraryReleaseAsset } from '@/app/app/(shell)/library/library-data';
import { LIBRARY_CATALOG_TABLE_COLUMNS } from '@/components/features/library/library-catalog-columns';
import { UnifiedTable } from '@/components/organisms/table';
import { DEMO_ARTIST_COVERS, DEMO_ARTIST_NAME } from '@/lib/demo-artist';

const BASE_ASSET: LibraryReleaseAsset = {
  id: 'fixture-release-released',
  title: 'Night Ferry',
  artist: DEMO_ARTIST_NAME,
  artworkUrl: DEMO_ARTIST_COVERS.nightFerry,
  previewUrl: 'https://cdn.invalid/preview.mp3',
  previewVerification: 'verified',
  videoUrl: null,
  waveformSeed: 17,
  smartLinkPath: '/fixture/night-ferry',
  releaseDate: '2026-04-28T00:00:00.000Z',
  releaseType: 'single',
  status: 'released',
  approvalStatus: 'approved',
  profileVisibility: 'visible',
  lifecycleStatus: 'active',
  trackCount: 1,
  providerCount: 2,
  providers: [
    { key: 'spotify', label: 'Spotify', url: 'https://open.spotify.invalid' },
    {
      key: 'apple_music',
      label: 'Apple Music',
      url: 'https://music.apple.invalid',
    },
  ],
  hasLyrics: true,
  hasArtwork: true,
  hasVideoLinks: false,
  assetKinds: ['preview', 'lyrics', 'providers'],
  genres: ['Melodic House'],
  spotifyPopularity: 68,
  targetPlaylistCount: 2,
  isExplicit: false,
  label: 'Harbour Tapes',
  upc: null,
  distributor: null,
  totalDurationMs: 212_000,
};

/**
 * The three catalog row states the column set must render honestly
 * (signed-in audit DE-04): a verified release, a draft with no duration or
 * verified preview, and an upcoming release. Presentation only: no request,
 * mutation or provider read.
 */
export const LIBRARY_CATALOG_FIXTURE_ASSETS: readonly LibraryReleaseAsset[] = [
  BASE_ASSET,
  {
    ...BASE_ASSET,
    id: 'fixture-release-draft',
    title: 'Undertow',
    artworkUrl: DEMO_ARTIST_COVERS.undertow,
    previewUrl: null,
    previewVerification: undefined,
    status: 'draft',
    approvalStatus: 'draft',
    providerCount: 0,
    providers: [],
    assetKinds: [],
    totalDurationMs: null,
  },
  {
    ...BASE_ASSET,
    id: 'fixture-release-upcoming',
    title: 'Harbour Lights',
    artworkUrl: DEMO_ARTIST_COVERS.harbourLights,
    releaseDate: '2027-06-01T00:00:00.000Z',
    previewUrl: null,
    previewVerification: undefined,
    status: 'scheduled',
    totalDurationMs: 184_000,
  },
];

export function LibraryCatalogRenderFixture() {
  return (
    <div
      data-testid='library-catalog-render-fixture'
      className='min-h-screen bg-base p-4 text-primary-token'
    >
      <UnifiedTable
        data={[...LIBRARY_CATALOG_FIXTURE_ASSETS]}
        columns={LIBRARY_CATALOG_TABLE_COLUMNS}
        enableVirtualization={false}
        getRowId={row => row.id}
        minWidth='0'
        caption='Library'
      />
    </div>
  );
}

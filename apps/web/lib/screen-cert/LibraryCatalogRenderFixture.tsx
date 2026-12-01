'use client';

import '@/styles/system-b-app.css';
import type { LibraryReleaseAsset } from '@/app/app/(shell)/library/library-data';
import { TrackRow } from '@/components/features/dashboard/organisms/release-provider-matrix/components/TrackRow';
import { ShellReleaseRow } from '@/components/features/dashboard/organisms/release-provider-matrix/shell-releases/ShellReleaseRow';
import { LIBRARY_CATALOG_TABLE_COLUMNS } from '@/components/features/library/library-catalog-columns';
import { UnifiedTable } from '@/components/organisms/table';
import { TABLE_MIN_WIDTHS } from '@/lib/constants/layout';
import { PROVIDER_CONFIG } from '@/lib/discography/config';
import type { ReleaseViewModel, TrackViewModel } from '@/lib/discography/types';

const BASE_ASSET: LibraryReleaseAsset = {
  id: 'fixture-release-released',
  title: 'Take Me Over',
  artist: 'Fixture Artist',
  artworkUrl: null,
  previewUrl: 'https://cdn.invalid/preview.mp3',
  previewVerification: 'verified',
  videoUrl: null,
  waveformSeed: 17,
  smartLinkPath: '/fixture/take-me-over',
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
  hasArtwork: false,
  hasVideoLinks: false,
  assetKinds: ['preview', 'lyrics', 'providers'],
  genres: ['Progressive House'],
  spotifyPopularity: 68,
  targetPlaylistCount: 2,
  isExplicit: false,
  label: null,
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
    title: 'Night Drive',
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
    title: 'Summer Lights',
    releaseDate: '2027-06-01T00:00:00.000Z',
    previewUrl: null,
    previewVerification: undefined,
    status: 'scheduled',
    totalDurationMs: 184_000,
  },
];

const FIXTURE_TRACK: TrackViewModel = {
  id: 'fixture-catalog-track',
  releaseId: BASE_ASSET.id,
  releaseSlug: 'take-me-over',
  title: 'Take Me Over (Extended Mix)',
  slug: 'take-me-over-extended',
  smartLinkPath: '/fixture/take-me-over-extended',
  trackNumber: 1,
  discNumber: 1,
  durationMs: 214_000,
  isrc: 'USABC2600001',
  isExplicit: false,
  previewUrl: null,
  audioUrl: null,
  audioFormat: null,
  providers: [],
};

const FIXTURE_RELEASE: ReleaseViewModel = {
  profileId: 'fixture-profile',
  id: 'fixture-shell-release',
  title: 'All This Noise EP',
  artistNames: ['Fixture Artist'],
  status: 'released',
  // ReleaseViewModel.artworkUrl is `string | undefined`, not null.
  artworkUrl: undefined,
  slug: 'all-this-noise',
  smartLinkPath: '/fixture/all-this-noise',
  providers: [],
  releaseType: 'ep',
  isExplicit: false,
  totalTracks: 0,
  totalDurationMs: 214_000,
  releaseDate: '2026-04-28',
  previewUrl: null,
  primaryIsrc: null,
  upc: null,
};

const selectFixtureRelease = () => {};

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
      <section className='mt-4 space-y-2' aria-label='Release tracks'>
        <ul data-testid='catalog-shell-release' aria-label='Releases'>
          <ShellReleaseRow
            release={FIXTURE_RELEASE}
            isSelected={false}
            onSelect={selectFixtureRelease}
          />
        </ul>
        <section
          aria-label='Release track table'
          data-testid='catalog-track-viewport'
          className='relative min-w-0 overflow-x-auto'
        >
          <table
            className='w-full'
            style={{ minWidth: TABLE_MIN_WIDTHS.LARGE }}
            data-testid='catalog-track-table'
          >
            <tbody>
              <TrackRow
                track={FIXTURE_TRACK}
                providerConfig={PROVIDER_CONFIG}
                allProviders={[]}
                columnCount={9}
              />
            </tbody>
          </table>
        </section>
        <div data-testid='catalog-track-stack'>
          <TrackRow
            track={FIXTURE_TRACK}
            providerConfig={PROVIDER_CONFIG}
            allProviders={[]}
            columnCount={9}
            renderMode='stack'
          />
        </div>
      </section>
    </div>
  );
}

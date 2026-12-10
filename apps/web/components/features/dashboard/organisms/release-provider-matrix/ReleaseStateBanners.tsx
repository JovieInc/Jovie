'use client';

import { useState } from 'react';
import type { ReleaseViewModel } from '@/lib/discography/types';
import type { DspMatch } from '@/lib/queries';
import { AppleMusicSyncBanner } from './AppleMusicSyncBanner';
import { ImportProgressBanner } from './ImportProgressBanner';
import { SmartLinkGateBanner } from './SmartLinkGateBanner';
import { SMART_LINK_SOFT_CAP } from './smart-link-gating';

interface ReleaseStateBannersProps {
  readonly rows: ReleaseViewModel[];
  readonly appleMusicMatches?: DspMatch[];
  readonly isAppleMusicEligibilityLoading?: boolean;
  readonly showImportProgress: boolean;
  readonly showReleasesTable: boolean;
  readonly artistName: string | null;
  readonly importedCount: number;
  readonly totalCount: number;
  readonly isAppleMusicConnected: boolean;
  readonly isImporting: boolean;
  readonly isSpotifyConnected: boolean;
  readonly isPro: boolean;
  readonly canAccessFutureReleases: boolean;
  readonly releasedCount: number;
  readonly unreleasedCount: number;
  readonly upcomingReleaseTitle?: string;
  readonly onAppleMusicMatchStatusChange: (
    connected: boolean,
    name: string | null
  ) => void;
}

export function ReleaseStateBanners({
  rows,
  appleMusicMatches,
  isAppleMusicEligibilityLoading,
  showImportProgress,
  showReleasesTable,
  artistName,
  importedCount,
  totalCount,
  isAppleMusicConnected,
  isImporting,
  isSpotifyConnected,
  isPro,
  canAccessFutureReleases,
  releasedCount,
  unreleasedCount,
  upcomingReleaseTitle,
  onAppleMusicMatchStatusChange,
}: ReleaseStateBannersProps) {
  const firstProfileId = rows[0]?.profileId;
  // Reserve the progress slot only once an import is in play. An import is
  // known at first paint (server status) or starts from a click, so an idle
  // catalog never shows an empty band above its rows. Once reserved, the slot
  // stays mounted so finishing an import does not remount the progress UI.
  const importInPlay = isImporting || showImportProgress;
  const [reserveImportSlot, setReserveImportSlot] = useState(importInPlay);
  if (importInPlay && !reserveImportSlot) setReserveImportSlot(true);

  return (
    <>
      {reserveImportSlot && (
        <div
          className='mx-3 lg:mx-4 mt-3 min-h-15'
          hidden={!showImportProgress}
          data-testid='release-import-progress-slot'
        >
          <ImportProgressBanner
            artistName={artistName}
            importedCount={importedCount}
            totalCount={totalCount}
            visible={showImportProgress}
          />
        </div>
      )}

      {showReleasesTable &&
        firstProfileId &&
        !isAppleMusicConnected &&
        !isImporting && (
          <AppleMusicSyncBanner
            profileId={firstProfileId}
            spotifyConnected={isSpotifyConnected}
            releases={rows}
            matches={appleMusicMatches}
            isLoading={isAppleMusicEligibilityLoading}
            onMatchStatusChange={onAppleMusicMatchStatusChange}
            className='mx-3 lg:mx-4 mt-3'
          />
        )}

      {showReleasesTable && !isPro && releasedCount > SMART_LINK_SOFT_CAP && (
        <SmartLinkGateBanner
          mode='soft-cap'
          releasedCount={releasedCount}
          softCap={SMART_LINK_SOFT_CAP}
          className='mx-3 lg:mx-4 mt-3'
        />
      )}

      {showReleasesTable &&
        !isPro &&
        !canAccessFutureReleases &&
        unreleasedCount > 0 && (
          <SmartLinkGateBanner
            mode='unreleased'
            unreleasedCount={unreleasedCount}
            upcomingReleaseTitle={upcomingReleaseTitle}
            className='mx-3 lg:mx-4 mt-3'
          />
        )}
    </>
  );
}

'use client';

import { useEffect, useMemo, useState } from 'react';
import { useDashboardData } from '@/app/app/(shell)/dashboard/DashboardDataContext';
import { LibraryLoadingState } from '@/app/app/(shell)/library/LibraryLoadingState';
import { LastSeen } from '@/app/app/(shell)/library/LibraryReleaseOverview';
import { LibrarySurface } from '@/app/app/(shell)/library/LibrarySurface';
import {
  buildLibraryDocumentAssets,
  buildLibraryMerchAssets,
  buildLibraryReleaseAssets,
  buildLibraryYouTubeAssets,
} from '@/app/app/(shell)/library/library-data';
import { buildLibraryTakeAssets } from '@/app/app/(shell)/library/library-take-assets';
import { ShellReleasesView } from '@/components/features/dashboard/organisms/release-provider-matrix/shell-releases/ShellReleasesView';
import { PageErrorState } from '@/features/feedback/PageErrorState';
import { RELEASE_IMPORT } from '@/lib/creator/segment-registry';
import type { CreatorDocumentListItem } from '@/lib/creator-documents/types';
import type { ReleaseViewModel } from '@/lib/discography/types';
import {
  isLibraryApprovalStatus,
  type LibraryApprovalStatus,
} from '@/lib/library/approval-status';
import type { LibraryAssetShareViewModel } from '@/lib/library/asset-share';
import type { LibraryMerchProductOption } from '@/lib/library/graph-types';
import type { LibraryPostReleaseBundle } from '@/lib/library/post-release-types';
import {
  isLibraryProfileVisibility,
  type LibraryProfileVisibility,
} from '@/lib/library/profile-visibility';
import type { LibraryRelationshipView } from '@/lib/library/track-drawer-types';
import type { LibraryMerchCard } from '@/lib/merch/types';
import { isPublicReleaseEligible } from '@/lib/profile/public-release-eligibility.shared';
import { useReleasesQuery } from '@/lib/queries/useReleasesQuery';
import type { TeleprompterTakeSummary } from '@/lib/teleprompter/takes/contract';
import type { PublicVideoListItem } from '@/lib/youtube-library/queries';
import { ReleaseTableSkeleton } from '../../releases/loading';
import { primaryProviderKeys, providerConfig } from './config';
import { ReleasesClientBoundary } from './ReleasesClientBoundary';

export type ReleaseCatalogView = 'list' | 'assets';

interface ReleaseCatalogPageClientProps {
  readonly view: ReleaseCatalogView;
  readonly merchCards?: readonly LibraryMerchCard[];
  readonly archivedMerchCards?: readonly LibraryMerchCard[];
  readonly archivedReleases?: readonly ReleaseViewModel[];
  readonly approvalStatusByAssetId?: Readonly<Record<string, string>>;
  readonly profileVisibilityByAssetId?: Readonly<Record<string, string>>;
  readonly assetShareByAssetId?: Readonly<
    Record<string, LibraryAssetShareViewModel>
  >;
  readonly creatorDocuments?: readonly CreatorDocumentListItem[];
  readonly youtubeVideos?: readonly PublicVideoListItem[];
  /** Private studio takes; listed in Work but never shared or shown on profile. */
  readonly teleprompterTakes?: readonly TeleprompterTakeSummary[];
  /** Takes are still streaming in, so an empty list is not known to be empty. */
  readonly teleprompterTakesPending?: boolean;
  readonly merchProducts?: readonly LibraryMerchProductOption[];
  readonly relationships?: readonly LibraryRelationshipView[];
  readonly postReleaseBundle?: LibraryPostReleaseBundle;
  readonly youtubeConnected?: boolean;
  readonly isImportingYouTube?: boolean;
  readonly youtubeImportDisabled?: boolean;
  readonly onImportYouTube?: () => void;
}

function toApprovalStatusMap(
  approvalStatusByAssetId: Readonly<Record<string, string>>
): ReadonlyMap<string, LibraryApprovalStatus> {
  const entries = Object.entries(approvalStatusByAssetId).flatMap(
    ([assetId, status]) =>
      isLibraryApprovalStatus(status) ? [[assetId, status] as const] : []
  );
  return new Map(entries);
}

function toProfileVisibilityMap(
  profileVisibilityByAssetId: Readonly<Record<string, string>>
): ReadonlyMap<string, LibraryProfileVisibility> {
  const entries = Object.entries(profileVisibilityByAssetId).flatMap(
    ([assetId, visibility]) =>
      isLibraryProfileVisibility(visibility)
        ? [[assetId, visibility] as const]
        : []
  );
  return new Map(entries);
}

export function ReleaseCatalogPageClient({
  view,
  merchCards = [],
  archivedMerchCards = [],
  archivedReleases = [],
  approvalStatusByAssetId = {},
  profileVisibilityByAssetId = {},
  assetShareByAssetId = {},
  creatorDocuments = [],
  youtubeVideos = [],
  teleprompterTakes = [],
  teleprompterTakesPending = false,
  merchProducts = [],
  relationships = [],
  postReleaseBundle,
  youtubeConnected = false,
  isImportingYouTube = false,
  youtubeImportDisabled = false,
  onImportYouTube,
}: ReleaseCatalogPageClientProps) {
  const { selectedProfile } = useDashboardData();
  const profileId = selectedProfile?.id ?? '';
  const hasProfile = Boolean(profileId);

  const {
    data: releases,
    isLoading,
    isError,
    dataUpdatedAt,
    isFetching,
    errorUpdatedAt,
    refetch,
    error,
  } = useReleasesQuery(profileId, {
    enabled: hasProfile,
  });

  const listReleases = useMemo(() => {
    if (view !== 'list' || !releases) return [];
    const approvals = toApprovalStatusMap(approvalStatusByAssetId);
    const visibility = toProfileVisibilityMap(profileVisibilityByAssetId);
    return releases.map(release => ({
      ...release,
      isPublicLink:
        selectedProfile?.isPublic === true &&
        visibility.get(release.id) === 'visible' &&
        isPublicReleaseEligible(
          {
            releaseDate: release.releaseDate,
            revealDate: release.revealDate,
            artworkUrl: release.artworkUrl,
            status: release.status,
            approvalStatus: approvals.get(release.id) ?? null,
            hasProviderLinks: release.providers.some(provider =>
              Boolean(provider.url?.trim())
            ),
          },
          undefined,
          { requireProviderLinks: true }
        ),
    }));
  }, [
    view,
    releases,
    approvalStatusByAssetId,
    profileVisibilityByAssetId,
    selectedProfile?.isPublic,
  ]);

  const settings =
    (selectedProfile?.settings as Record<string, unknown> | null) ?? {};

  const spotifyConnected = Boolean(selectedProfile?.spotifyId);
  const spotifyArtistName =
    (settings.spotifyArtistName as string | null) ?? null;
  const appleMusicConnected = Boolean(selectedProfile?.appleMusicId);
  const appleMusicArtistName =
    (settings.appleMusicArtistName as string | null) ?? null;
  const allowArtworkDownloads =
    (settings.allowArtworkDownloads as boolean) ?? false;
  const spotifyImportStatus =
    (settings.spotifyImportStatus as string) ?? 'idle';
  const spotifyImportTotal =
    typeof settings.spotifyImportTotal === 'number'
      ? settings.spotifyImportTotal
      : 0;

  // A query reset may drop the rows before a retry fails. Keep just the
  // last successful count in this mounted view, scoped to its profile.
  const [snapshot, setSnapshot] = useState<{
    profileId: string;
    updatedAt: number;
    count: number;
  }>();
  const releaseCount = releases?.length;
  useEffect(() => {
    if (releaseCount !== undefined && dataUpdatedAt) {
      setSnapshot({ profileId, updatedAt: dataUpdatedAt, count: releaseCount });
    }
  }, [profileId, dataUpdatedAt, releaseCount]);

  // Keep cached releases usable during background failures. Retry only
  // after the query has completed its own attempts, and stop on unmount.
  useEffect(() => {
    if (!hasProfile || !isError || isFetching) return;
    const timer = window.setTimeout(() => void refetch(), 30000);
    return () => window.clearTimeout(timer);
  }, [hasProfile, isError, isFetching, refetch, profileId, errorUpdatedAt]);

  if (hasProfile && isError && releases === undefined) {
    return (
      <div className='flex flex-1 flex-col items-center justify-center text-center'>
        <div>
          <PageErrorState
            title={RELEASE_IMPORT.failure}
            message='Nothing is lost. Jovie is trying again.'
            error={error instanceof Error ? error : undefined}
            actionLabel='Try Now'
            onRetry={() => void refetch()}
            extraContext={{ Profile: profileId }}
          />
          {snapshot?.profileId === profileId && (
            <LastSeen updatedAt={snapshot.updatedAt} count={snapshot.count} />
          )}
        </div>
      </div>
    );
  }

  if (view === 'assets') {
    if (!hasProfile) {
      return <LibrarySurface assets={[]} />;
    }

    if (releases === undefined) {
      return <LibraryLoadingState />;
    }

    const artistName =
      spotifyArtistName ??
      appleMusicArtistName ??
      selectedProfile?.displayName?.trim() ??
      selectedProfile?.username ??
      'Artist';

    const approvalStatusMap = toApprovalStatusMap(approvalStatusByAssetId);
    const profileVisibilityMap = toProfileVisibilityMap(
      profileVisibilityByAssetId
    );
    const artistHandle =
      selectedProfile?.usernameNormalized?.trim() ||
      selectedProfile?.username?.trim() ||
      null;

    const withShare = (
      asset: ReturnType<typeof buildLibraryReleaseAssets>[number]
    ) => ({
      ...asset,
      share: assetShareByAssetId[asset.id] ?? null,
    });
    const assets = [
      ...buildLibraryReleaseAssets(
        [...releases, ...archivedReleases],
        approvalStatusMap,
        profileVisibilityMap,
        artistName
      ).map(withShare),
      ...buildLibraryMerchAssets(
        [...merchCards, ...archivedMerchCards],
        artistName,
        approvalStatusMap,
        profileVisibilityMap
      ).map(withShare),
      ...buildLibraryYouTubeAssets(
        youtubeVideos,
        artistName,
        approvalStatusMap,
        profileVisibilityMap
      ).map(withShare),
      ...buildLibraryDocumentAssets(
        creatorDocuments,
        artistName,
        approvalStatusMap,
        profileVisibilityMap
      ).map(withShare),
      ...buildLibraryTakeAssets(teleprompterTakes, artistName),
    ];

    if (assets.length === 0 && teleprompterTakesPending) {
      return <LibraryLoadingState />;
    }

    return (
      <LibrarySurface
        profileId={profileId}
        artistHandle={artistHandle}
        canSyncSpotify={spotifyConnected}
        youtubeConnected={youtubeConnected}
        isImportingYouTube={isImportingYouTube}
        youtubeImportDisabled={youtubeImportDisabled}
        onImportYouTube={onImportYouTube}
        merchProducts={
          merchProducts.length > 0
            ? merchProducts
            : merchCards.map(card => ({
                id: card.id,
                title: card.title,
              }))
        }
        relationships={relationships}
        postReleaseBundle={postReleaseBundle}
        showReleaseOverview={!teleprompterTakesPending}
        lastSeen={
          isError && dataUpdatedAt
            ? { count: releases.length, updatedAt: dataUpdatedAt }
            : undefined
        }
        assets={assets}
      />
    );
  }

  if (!releases && isLoading) {
    return <ReleaseTableSkeleton showHeader={false} />;
  }

  if (releases === undefined) {
    return <ReleaseTableSkeleton showHeader={false} />;
  }

  return (
    <ReleasesClientBoundary>
      <ShellReleasesView
        releases={listReleases}
        providerConfig={providerConfig}
        primaryProviders={primaryProviderKeys}
        artistName={spotifyArtistName ?? appleMusicArtistName ?? null}
        allowArtworkDownloads={allowArtworkDownloads}
        spotifyConnected={spotifyConnected}
        appleMusicConnected={appleMusicConnected}
        initialImporting={spotifyImportStatus === 'importing'}
        initialTotalCount={spotifyImportTotal}
      />
    </ReleasesClientBoundary>
  );
}

'use client';
import { Button } from '@jovie/ui';
import { lazy, Suspense } from 'react';
import { EmptyState } from '@/components/molecules/EmptyState';
import { ReleaseCovers } from '@/components/molecules/ReleaseCovers';
import { DialogLoadingSkeleton } from '@/components/organisms/DialogLoadingSkeleton';
import { PageShell } from '@/components/organisms/PageShell';
import { RELEASE_IMPORT } from '@/lib/creator/segment-registry';
import type { ReleaseViewModel } from '@/lib/discography/types';
import type { ReleaseContext } from '@/lib/release-tasks/applicability';

// Lazy load AddReleaseSidebar

const ImportProgressBanner = lazy(() =>
  import('./ImportProgressBanner').then(m => ({
    default: m.ImportProgressBanner,
  }))
);

const AppleMusicSyncBanner = lazy(() =>
  import('./AppleMusicSyncBanner').then(m => ({
    default: m.AppleMusicSyncBanner,
  }))
);

const SmartLinkGateBanner = lazy(() =>
  import('./SmartLinkGateBanner').then(m => ({
    default: m.SmartLinkGateBanner,
  }))
);

const ReleasePlanWizard = lazy(() =>
  import('./ReleasePlanWizard').then(m => ({
    default: m.ReleasePlanWizard,
  }))
);

const SMART_LINK_SOFT_CAP = 100;

export function ReleaseImportProgressNotice({
  visible,
  artistName,
  importedCount,
  totalCount,
}: {
  readonly visible: boolean;
  readonly artistName: string | null;
  readonly importedCount: number;
  readonly totalCount: number;
}) {
  return (
    <div
      className='mx-3 lg:mx-4 mt-3 min-h-15'
      data-testid='release-import-progress-slot'
    >
      <Suspense fallback={<div className='h-15' aria-hidden />}>
        <ImportProgressBanner
          artistName={artistName}
          importedCount={importedCount}
          totalCount={totalCount}
          visible={visible}
        />
      </Suspense>
    </div>
  );
}

export function ReleaseAppleMusicSyncNotice({
  showReleasesTable,
  profileId,
  isAppleMusicConnected,
  isImporting,
  spotifyConnected,
  releases,
  onMatchStatusChange,
}: {
  readonly showReleasesTable: boolean;
  readonly profileId: string | null;
  readonly isAppleMusicConnected: boolean;
  readonly isImporting: boolean;
  readonly spotifyConnected: boolean;
  readonly releases: ReleaseViewModel[];
  readonly onMatchStatusChange: (
    connected: boolean,
    name: string | null
  ) => void;
}) {
  if (
    !showReleasesTable ||
    !profileId ||
    isAppleMusicConnected ||
    isImporting
  ) {
    return null;
  }

  return (
    <Suspense fallback={null}>
      <AppleMusicSyncBanner
        profileId={profileId}
        spotifyConnected={spotifyConnected}
        releases={releases}
        onMatchStatusChange={onMatchStatusChange}
        className='mx-3 lg:mx-4 mt-3'
      />
    </Suspense>
  );
}

export function ReleaseSmartLinkNotices({
  showReleasesTable,
  isPro,
  releasedCount,
  canAccessFutureReleases,
  unreleasedCount,
}: {
  readonly showReleasesTable: boolean;
  readonly isPro: boolean;
  readonly releasedCount: number;
  readonly canAccessFutureReleases: boolean;
  readonly unreleasedCount: number;
}) {
  if (!showReleasesTable || isPro) {
    return null;
  }

  const showSoftCap = releasedCount > SMART_LINK_SOFT_CAP;
  const showUnreleased = !canAccessFutureReleases && unreleasedCount > 0;

  return (
    <>
      {showSoftCap ? (
        <Suspense fallback={null}>
          <SmartLinkGateBanner
            mode='soft-cap'
            releasedCount={releasedCount}
            softCap={SMART_LINK_SOFT_CAP}
            className='mx-3 lg:mx-4 mt-3'
          />
        </Suspense>
      ) : null}
      {showUnreleased ? (
        <Suspense fallback={null}>
          <SmartLinkGateBanner
            mode='unreleased'
            unreleasedCount={unreleasedCount}
            className='mx-3 lg:mx-4 mt-3'
          />
        </Suspense>
      ) : null}
    </>
  );
}

export function ConnectedReleaseEmptyState({
  visible,
  canCreateManualReleases,
  isSyncing,
  onSync,
  onCreateManual,
}: {
  readonly visible: boolean;
  readonly canCreateManualReleases: boolean;
  readonly isSyncing: boolean;
  readonly onSync: () => void | Promise<void>;
  readonly onCreateManual: () => void;
}) {
  if (!visible) {
    return null;
  }

  const description = canCreateManualReleases
    ? 'Sync from Spotify or create one manually to start generating smart links.'
    : 'Sync from Spotify to start generating smart links.';

  return (
    <PageShell
      frame='none'
      contentPadding='none'
      className='mt-2.5'
      data-testid='release-table-shell'
    >
      <EmptyState
        heading={RELEASE_IMPORT.text}
        icon={<ReleaseCovers />}
        description={description}
        testId='releases-empty-state-connected'
        actionSlot={
          <>
            <Button
              size='sm'
              disabled={isSyncing}
              onClick={onSync}
              data-testid='sync-spotify-empty-state'
            >
              {isSyncing ? 'Syncing...' : RELEASE_IMPORT.action}
            </Button>
            {canCreateManualReleases && (
              <Button
                size='sm'
                variant='ghost'
                onClick={onCreateManual}
                data-testid='create-release-empty-state'
              >
                Create Release
              </Button>
            )}
          </>
        }
      />
    </PageShell>
  );
}

export function ReleasePlanDialog({
  open,
  release,
  isGateLoading,
  canGenerateReleasePlans,
  isGeneratingReleasePlan,
  onClose,
  onSubmit,
}: {
  readonly open: boolean;
  readonly release: ReleaseViewModel | null;
  readonly isGateLoading: boolean;
  readonly canGenerateReleasePlans: boolean;
  readonly isGeneratingReleasePlan: boolean;
  readonly onClose: () => void;
  readonly onSubmit: (ctx?: ReleaseContext) => Promise<void>;
}) {
  const isVisible = open && release !== null;

  return (
    <Suspense
      fallback={
        isVisible ? (
          <DialogLoadingSkeleton open onClose={onClose} size='sm' rows={3} />
        ) : null
      }
    >
      {isVisible && release ? (
        <ReleasePlanWizard
          open
          releaseTitle={release.title}
          isGateLoading={isGateLoading}
          canGenerateReleasePlans={canGenerateReleasePlans}
          isGeneratingReleasePlan={isGeneratingReleasePlan}
          onClose={onClose}
          onSubmit={onSubmit}
        />
      ) : null}
    </Suspense>
  );
}

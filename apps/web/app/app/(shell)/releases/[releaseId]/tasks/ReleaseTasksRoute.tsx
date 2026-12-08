import { notFound, redirect } from 'next/navigation';
import { Suspense } from 'react';
import { loadAppShellRouteContext } from '@/app/app/(shell)/app-shell-route-context';
import {
  ReleaseTaskPage,
  ReleaseTaskPageSkeleton,
} from '@/components/features/dashboard/release-tasks';
import { ReleaseFaceApprovals } from '@/components/features/dashboard/release-tasks/ReleaseFaceApprovals';
import { ReleasePlanUpgradeInterstitial } from '@/components/features/dashboard/tasks/TasksUpgradeInterstitial';
import { APP_ROUTES, buildReleaseTasksRoute } from '@/constants/routes';
import { getCurrentUserEntitlements } from '@/lib/entitlements/server';
import { emptyFaceApprovals } from '@/lib/releases/face-approvals';
import { saveFaceApprovals } from './face-approval-actions';
import {
  loadReleaseFaceApprovals,
  loadReleaseTaskRouteRelease,
} from './release-tasks-data';

interface ReleaseTasksRouteProps {
  readonly params: Promise<{ releaseId: string }>;
}

export async function ReleaseTasksRoute({ params }: ReleaseTasksRouteProps) {
  const { releaseId } = await params;

  return (
    <Suspense fallback={<ReleaseTaskPageSkeleton />}>
      <ReleaseTasksContent releaseId={releaseId} />
    </Suspense>
  );
}

async function ReleaseTasksContent({
  releaseId,
}: Readonly<{ releaseId: string }>) {
  const route = buildReleaseTasksRoute(releaseId);
  const [routeContext, entitlements] = await Promise.all([
    loadAppShellRouteContext({
      route,
      dashboardErrorLogMessage:
        'Dashboard data load failed on release tasks page',
      dashboardErrorMessage:
        'Failed to load release task data. Please refresh the page.',
    }),
    getCurrentUserEntitlements(),
  ]);

  if (!routeContext.ok) {
    return routeContext.error;
  }

  const { profileId } = routeContext;
  if (!profileId) {
    redirect(APP_ROUTES.START);
  }

  const release = await loadReleaseTaskRouteRelease({ releaseId, profileId });

  if (!release) {
    notFound();
  }

  if (!entitlements.canAccessTasksWorkspace) {
    return <ReleasePlanUpgradeInterstitial releaseTitle={release.title} />;
  }

  const showFaceApprovals =
    release.releaseType === 'music_video' && !release.deletedAt;
  const roster = showFaceApprovals
    ? await loadReleaseFaceApprovals(releaseId)
    : undefined;

  return (
    <ReleaseTaskPage
      profileId={profileId}
      releaseId={releaseId}
      releaseTitle={release.title ?? 'Release'}
      releaseDate={release.releaseDate}
      faceApprovals={
        showFaceApprovals ? (
          <ReleaseFaceApprovals
            key={releaseId}
            initialFaces={roster?.faces ?? emptyFaceApprovals}
            initialRevision={roster?.revision ?? 0}
            save={saveFaceApprovals.bind(null, releaseId)}
          />
        ) : undefined
      }
      showMetadataAgentPanel={
        entitlements.isAdmin || entitlements.canAccessMetadataSubmissionAgent
      }
    />
  );
}

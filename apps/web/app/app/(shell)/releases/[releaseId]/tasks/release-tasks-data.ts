import 'server-only';

import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { discogReleases } from '@/lib/db/schema/content';
import { releaseFaceApprovals } from '@/lib/db/schema/release-face-approvals';

interface LoadReleaseTaskRouteReleaseOptions {
  readonly releaseId: string;
  readonly profileId: string;
}

export type ReleaseTaskRouteRelease = NonNullable<
  Awaited<ReturnType<typeof loadReleaseTaskRouteRelease>>
>;

export async function loadReleaseTaskRouteRelease({
  releaseId,
  profileId,
}: LoadReleaseTaskRouteReleaseOptions) {
  const [release] = await db
    .select({
      title: discogReleases.title,
      artworkUrl: discogReleases.artworkUrl,
      metadata: discogReleases.metadata,
      releaseDate: discogReleases.releaseDate,
      releaseType: discogReleases.releaseType,
      deletedAt: discogReleases.deletedAt,
    })
    .from(discogReleases)
    .where(
      and(
        eq(discogReleases.id, releaseId),
        eq(discogReleases.creatorProfileId, profileId)
      )
    )
    .limit(1);

  return release ?? null;
}

export async function loadReleaseFaceApprovals(releaseId: string) {
  const [roster] = await db
    .select({
      faces: releaseFaceApprovals.faces,
      revision: releaseFaceApprovals.revision,
    })
    .from(releaseFaceApprovals)
    .where(eq(releaseFaceApprovals.releaseId, releaseId))
    .limit(1);
  return roster;
}

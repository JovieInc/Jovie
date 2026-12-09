'use server';

import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { loadAppShellRouteContext } from '@/app/app/(shell)/app-shell-route-context';
import { buildReleaseTasksRoute } from '@/constants/routes';
import { db } from '@/lib/db';
import { releaseFaceApprovals } from '@/lib/db/schema/release-face-approvals';
import { canAccessTasksWorkspace } from '@/lib/entitlements/tasks-gate';
import { getFaceApprovalsError } from '@/lib/releases/face-approvals';
import { loadReleaseTaskRouteRelease } from './release-tasks-data';

const saveInput = z.object({
  revision: z.number().int().min(0).max(2_147_483_646),
  faces: z.object({
    approved: z.array(z.string().trim()),
    unapproved: z.array(z.string().trim()),
  }),
});

export async function saveFaceApprovals(
  releaseId: string,
  input: z.input<typeof saveInput>
) {
  const parsed = saveInput.safeParse(input);
  if (!z.string().uuid().safeParse(releaseId).success) {
    return { ok: false, message: 'This release is unavailable.' } as const;
  }
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? 'Check the face labels.',
    } as const;
  }

  const { revision, faces } = parsed.data;
  const validationError = getFaceApprovalsError(faces);
  if (validationError) {
    return { ok: false, message: validationError } as const;
  }

  const routeContext = await loadAppShellRouteContext({
    route: buildReleaseTasksRoute(releaseId),
    dashboardErrorLogMessage:
      'Dashboard data load failed during face approval save',
    dashboardErrorMessage: 'Could not verify release access.',
  });

  if (
    !routeContext.ok ||
    !routeContext.profileId ||
    !(await canAccessTasksWorkspace())
  ) {
    return { ok: false, message: 'This release is unavailable.' } as const;
  }

  const release = await loadReleaseTaskRouteRelease({
    releaseId,
    profileId: routeContext.profileId,
  });
  if (release?.releaseType !== 'music_video' || release.deletedAt) {
    return { ok: false, message: 'This release is unavailable.' } as const;
  }

  const nextRevision = revision + 1;
  const rows =
    revision === 0
      ? await db
          .insert(releaseFaceApprovals)
          .values({ releaseId, faces, revision: nextRevision })
          .onConflictDoNothing()
          .returning({ revision: releaseFaceApprovals.revision })
      : await db
          .update(releaseFaceApprovals)
          .set({ faces, revision: nextRevision, updatedAt: new Date() })
          .where(
            and(
              eq(releaseFaceApprovals.releaseId, releaseId),
              eq(releaseFaceApprovals.revision, revision)
            )
          )
          .returning({ revision: releaseFaceApprovals.revision });

  if (rows.length === 0) {
    return {
      ok: false,
      message:
        'This roster changed elsewhere. Copy your edits, then reload to see the latest roster.',
    } as const;
  }

  return { ok: true, revision: nextRevision } as const;
}

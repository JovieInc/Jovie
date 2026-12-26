'use server';

import { and, eq, isNull, notInArray } from 'drizzle-orm';
import { requireProfileId } from '@/app/app/(shell)/dashboard/requireProfileId';
import { projectProfileApproval } from '@/lib/approvals/profile-approval';
import { loadReleaseDraftInboxItems } from '@/lib/approvals/release-draft-inbox.server';
import { getCachedAuth } from '@/lib/auth/cached';
import { db } from '@/lib/db';
import { tasks } from '@/lib/db/schema/tasks';
import { canAccessTasksWorkspace } from '@/lib/entitlements/tasks-gate';
import { getProfileTeamRole, listProfileApprovals } from '@/lib/team/approvals';
import { listPendingReleaseLinksForUser } from '@/lib/youtube-library/queries';
import type { Approval } from './approval';

async function taskReviews(profileId: string): Promise<Approval[]> {
  if (!(await canAccessTasksWorkspace())) return [];
  const rows = await db
    .select({
      id: tasks.id,
      name: tasks.title,
      due: tasks.dueAt,
      category: tasks.category,
      version: tasks.mutationVersion,
      description: tasks.description,
    })
    .from(tasks)
    .where(
      and(
        eq(tasks.creatorProfileId, profileId),
        eq(tasks.agentStatus, 'awaiting_review'),
        notInArray(tasks.status, ['done', 'cancelled']),
        isNull(tasks.archivedAt),
        isNull(tasks.deletedAt)
      )
    );
  return rows.map(row => ({
    kind: 'task',
    id: row.id,
    name: row.name,
    version: row.version,
    show: row.category === 'show',
    deadline: row.due?.getTime(),
    detail: row.description || 'Ready for your review',
  }));
}

async function profileReviews(
  profileId: string,
  appUserId: string
): Promise<Approval[]> {
  if ((await getProfileTeamRole(db, profileId, appUserId)).role !== 'owner')
    return [];
  const result = await listProfileApprovals(db, { profileId, appUserId });
  if (!result.ok) return [];
  return result.approvals
    .filter(
      row => row.status === 'pending' && row.expiresAt.getTime() > Date.now()
    )
    .map(row => {
      const item = projectProfileApproval(row, appUserId);
      return {
        kind: 'profile',
        id: row.id,
        name: item.title,
        detail: item.recommendation,
        deadline: row.expiresAt.getTime(),
      };
    });
}

export async function readApprovals(
  expectedProfile: string
): Promise<Approval[]> {
  const { userId } = await getCachedAuth();
  if (!userId || (await requireProfileId()) !== expectedProfile) return [];
  const [tasksWaiting, requests, links, drafts] = await Promise.all([
    taskReviews(expectedProfile),
    profileReviews(expectedProfile, userId),
    listPendingReleaseLinksForUser(userId),
    loadReleaseDraftInboxItems(userId),
  ]);
  const items: Approval[] = [...tasksWaiting, ...requests];
  for (const link of links)
    items.push({
      kind: 'youtube',
      id: link.id,
      name: `Approve the ${link.videoTitle} link`,
      detail: link.isrc
        ? `YouTube recording ${link.isrc}`
        : 'Match this YouTube video to your catalog',
    });
  for (const { id, title, revision, payload, send, facts } of drafts) {
    if (send || payload.hold) continue;
    items.push({
      kind: 'draft',
      id,
      revision,
      name: title,
      detail: payload.body,
      sms: payload.channel === 'sms',
      audience: facts.join(' '),
    });
  }
  return items;
}

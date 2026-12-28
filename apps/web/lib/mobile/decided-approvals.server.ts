import 'server-only';
import {
  and,
  desc,
  sql as drizzleSql,
  eq,
  exists,
  isNotNull,
  or,
} from 'drizzle-orm';
import { db } from '@/lib/db';
import { approvalQueueItems as items } from '@/lib/db/schema/approval-queue';
import { workflowRuns } from '@/lib/db/schema/connectors';
import { profileActionApprovals as approvals } from '@/lib/db/schema/profile-approvals';

// A recipient can own more than one artist. Verify each decision against
// its source, without returning the approval payload or refilling the queue.
export function readDecidedApprovals(actorId: string, profileId: string) {
  return db
    .select({
      id: items.id,
      title: items.title,
      decision: items.decision,
      decidedAt: items.decidedAt,
    })
    .from(items)
    .where(
      and(
        eq(items.workspace, 'customer'),
        eq(items.recipientUserId, actorId),
        eq(items.state, 'decided'),
        isNotNull(items.decision),
        isNotNull(items.decidedAt),
        or(
          and(
            eq(items.source, 'profile-approval'),
            exists(
              db
                .select({ id: approvals.id })
                .from(approvals)
                .where(
                  and(
                    eq(approvals.creatorProfileId, profileId),
                    eq(items.sourceRef, drizzleSql`${approvals.id}::text`)
                  )
                )
            )
          ),
          and(
            eq(items.source, 'release-draft'),
            exists(
              db
                .select({ id: workflowRuns.id })
                .from(workflowRuns)
                .where(
                  and(
                    eq(workflowRuns.userId, actorId),
                    drizzleSql`${workflowRuns.id}::text = ${items.payload}->>'runId'`,
                    drizzleSql`${workflowRuns.stepOutputs}->'designPartner'->>'creatorProfileId' = ${profileId}`
                  )
                )
            )
          )
        )
      )
    )
    .orderBy(desc(items.decidedAt), desc(items.id))
    .limit(100);
}

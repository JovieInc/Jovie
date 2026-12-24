import 'server-only';

import { desc, eq } from 'drizzle-orm';
import { type DbOrTransaction, db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { waitlistAuditLogs, waitlistEntries } from '@/lib/db/schema/waitlist';
import type { GoldenPathAdmissionReason } from '@/lib/waitlist/golden-path-admission';

/** Holds caused by our own checks, never by the artist or by capacity. */
const UNREADY_CHECK_HOLDS: ReadonlySet<unknown> =
  new Set<GoldenPathAdmissionReason>([
    'hold_golden_path_not_green',
    'hold_learnings_unavailable',
  ]);

/**
 * True when the latest recorded decision held this entry because our checks
 * were not green or could not be read. The audit log is the record: a
 * resubmission overwrites the entry's own reason with `already_waitlisted`.
 */
export async function isHeldByUnreadyChecks(
  client: DbOrTransaction,
  entryId: string
): Promise<boolean> {
  const [latest] = await client
    .select({
      toStatus: waitlistAuditLogs.toStatus,
      metadata: waitlistAuditLogs.metadata,
    })
    .from(waitlistAuditLogs)
    .where(eq(waitlistAuditLogs.waitlistEntryId, entryId))
    .orderBy(desc(waitlistAuditLogs.createdAt))
    .limit(1);
  return (
    latest?.toStatus === 'waitlisted' &&
    UNREADY_CHECK_HOLDS.has(latest.metadata?.goldenPathHold)
  );
}

/** Whether this account may be decided again when the person comes back. */
export async function canReconsiderHeldAccount(
  appUserId: string
): Promise<boolean> {
  const [entry] = await db
    .select({ id: waitlistEntries.id, status: waitlistEntries.status })
    .from(users)
    .innerJoin(waitlistEntries, eq(waitlistEntries.id, users.waitlistEntryId))
    .where(eq(users.id, appUserId))
    .limit(1);
  return (
    entry?.status === 'waitlisted' &&
    (await isHeldByUnreadyChecks(db, entry.id))
  );
}

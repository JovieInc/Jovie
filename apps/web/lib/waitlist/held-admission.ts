import 'server-only';

import { desc, eq } from 'drizzle-orm';
import { type DbOrTransaction, db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { waitlistAuditLogs, waitlistEntries } from '@/lib/db/schema/waitlist';
import { readPlacesOpenAt } from '@/lib/waitlist/daily-place';
import type { GoldenPathAdmissionReason } from '@/lib/waitlist/golden-path-admission';
import { isUnqualifiedSignupEntry } from '@/lib/waitlist/signup-entry';

/**
 * Holds that say nothing about the artist: our own checks, a full day, or
 * ranking (no longer a hold, but it may be on record).
 */
const RETURNABLE_HOLDS: readonly GoldenPathAdmissionReason[] = [
  'hold_golden_path_not_green',
  'hold_learnings_unavailable',
  'hold_capacity_full',
  'hold_outranked',
  'hold_auto_accept_disabled',
  'hold_open_learnings',
  'hold_support_load',
];

/**
 * The hold on the latest recorded decision, when it lets the artist be decided
 * again on return; otherwise null. The audit log is the record: a
 * resubmission overwrites the entry's own reason with `already_waitlisted`.
 */
export async function readReturnableHold(
  client: DbOrTransaction,
  entryId: string
): Promise<GoldenPathAdmissionReason | null> {
  const [latest] = await client
    .select({
      toStatus: waitlistAuditLogs.toStatus,
      metadata: waitlistAuditLogs.metadata,
    })
    .from(waitlistAuditLogs)
    .where(eq(waitlistAuditLogs.waitlistEntryId, entryId))
    .orderBy(desc(waitlistAuditLogs.createdAt))
    .limit(1);
  if (latest?.toStatus !== 'waitlisted') return null;
  return (
    RETURNABLE_HOLDS.find(hold => hold === latest.metadata?.goldenPathHold) ??
    null
  );
}

/**
 * What an artist gets on return: a new decision, or the time to come back
 * when they were held by a full day and today's places are used too.
 */
export async function readReturnOptions(
  client: DbOrTransaction,
  entryId: string
): Promise<{
  hold: GoldenPathAdmissionReason | null;
  recheckAdmission: boolean;
  placesOpenAt: string | null;
}> {
  const hold = await readReturnableHold(client, entryId);
  const placesOpenAt =
    hold === 'hold_capacity_full' ? await readPlacesOpenAt() : null;
  return {
    hold,
    recheckAdmission: hold !== null && placesOpenAt === null,
    placesOpenAt: placesOpenAt?.toISOString() ?? null,
  };
}

// The public gate can be off while an account is still on hold.
export async function readAccountEntryId(appUserId: string) {
  const [account] = await db
    .select({ entryId: users.waitlistEntryId })
    .from(users)
    .where(eq(users.id, appUserId))
    .limit(1);
  return account?.entryId ?? null;
}

/**
 * Every gated sign-up gets an entry the moment it signs in, before it has told
 * us who the artist is. That entry is not a request: nothing was decided about
 * it, so the person belongs in setup and never on the held step.
 */
export async function accountStillNeedsSetup(
  appUserId: string
): Promise<boolean> {
  const [entry] = await db
    .select({ source: waitlistEntries.source, status: waitlistEntries.status })
    .from(users)
    .innerJoin(waitlistEntries, eq(waitlistEntries.id, users.waitlistEntryId))
    .where(eq(users.id, appUserId))
    .limit(1);
  return entry ? isUnqualifiedSignupEntry(entry) : false;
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
    (await readReturnableHold(db, entry.id)) !== null
  );
}

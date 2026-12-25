import {
  and,
  sql as drizzleSql,
  eq,
  exists,
  gte,
  inArray,
  isNull,
  lte,
  notExists,
  or,
} from 'drizzle-orm';
import type { TransactionType } from '@/lib/db/client/types';
import { users } from '@/lib/db/schema/auth';
import { baUsers } from '@/lib/db/schema/better-auth';
import { testAccountLeases } from '@/lib/db/schema/test-account-leases';
import { waitlistEntries } from '@/lib/db/schema/waitlist';

// The only inbox identities cleanup may touch are exact server-minted
// recipients with a matching expired lease. No mailbox configuration or
// caller-provided recipient can expand this set.
export async function inboxLeasePool(tx: TransactionType, now: Date) {
  const rows = await tx
    .select({ email: testAccountLeases.email })
    .from(testAccountLeases)
    .where(
      and(
        eq(testAccountLeases.owner, 'inbox-delivery'),
        isNull(testAccountLeases.closedAt),
        lte(testAccountLeases.expiresAt, now)
      )
    );
  return rows
    .map(row => row.email)
    .filter(email =>
      /^signup\+synthetic-canary-(?<lease>[a-f0-9]{20})@inbound\.jov\.ie$/u.test(
        email
      )
    );
}

/** Drops the waitlist entries of removed pool accounts, and no others. */
export async function forgetInboxWaitlistEntries(
  tx: TransactionType,
  pool: readonly string[],
  removedEmails: readonly string[]
): Promise<void> {
  if (!pool.length) return;
  await tx.delete(waitlistEntries).where(
    inArray(
      waitlistEntries.emailNormalized,
      removedEmails.filter(email => pool.includes(email))
    )
  );
}

/**
 * Removes the sign-in identity of a sign-up that never got its app user:
 * provisioning swallows its own errors, so that identity would otherwise
 * hold the pool address for good. Only for an expired, still open lease that
 * predates the identity, and only while no app user has its id or address.
 */
export async function forgetHalfCreatedInboxIdentities(
  tx: TransactionType,
  pool: readonly string[],
  now: Date
): Promise<void> {
  if (!pool.length) return;
  const email = drizzleSql`lower(${baUsers.email})`;
  await tx.delete(baUsers).where(
    and(
      inArray(email, [...pool]),
      exists(
        tx
          .select({ id: testAccountLeases.id })
          .from(testAccountLeases)
          .where(
            and(
              eq(testAccountLeases.email, email),
              isNull(testAccountLeases.closedAt),
              lte(testAccountLeases.expiresAt, now),
              gte(baUsers.createdAt, testAccountLeases.createdAt)
            )
          )
      ),
      notExists(
        tx
          .select({ id: users.id })
          .from(users)
          .where(
            or(
              eq(users.betterAuthUserId, baUsers.id),
              eq(drizzleSql`lower(${users.email})`, email)
            )
          )
      )
    )
  );
}

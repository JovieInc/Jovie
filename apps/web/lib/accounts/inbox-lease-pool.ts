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
import { buildSyntheticPrincipalEmail } from '@/lib/synthetic/principals';

/**
 * Leaseable addresses on the canary inbox (JOV-17790). Cloudflare Email
 * Routing has no catch-all on a subdomain, and plus-addressing is a zone-wide
 * switch, so each address needs its own literal routing rule. The set is
 * therefore fixed: an address is leased, signed up, removed by the cleanup
 * job, and only then leased again to a new run.
 *
 * Two, because the delivery walk runs one at a time on the 12-hour
 * certification clock and cleanup runs every six hours: one address in use,
 * one spare for a run whose cleanup failed. When both are held the lease is
 * refused, so a stuck cleanup stops the proof instead of weakening it.
 */
export const INBOX_LEASE_POOL_SIZE = 2;

export function inboxLeasePool(
  mailboxBase: string | undefined
): readonly string[] {
  if (!mailboxBase?.trim()) return [];
  return Array.from({ length: INBOX_LEASE_POOL_SIZE }, (_, index) =>
    buildSyntheticPrincipalEmail(
      mailboxBase,
      'canary',
      `pool${String(index + 1).padStart(3, '0')}`
    )
  );
}

/** `pool001`: names a pool address in reports without the mailbox. */
export function inboxAddressLabel(email: string): string {
  return email.slice(email.lastIndexOf('-') + 1, email.lastIndexOf('@'));
}

/** Drops the waitlist entries of removed pool accounts, and no others. */
export async function forgetInboxWaitlistEntries(
  tx: TransactionType,
  pool: readonly string[],
  removedEmails: readonly string[]
): Promise<void> {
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

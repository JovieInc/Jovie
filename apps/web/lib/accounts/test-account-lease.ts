import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { and, count, sql as drizzleSql, eq, isNull } from 'drizzle-orm';
import type { DbOrTransaction } from '@/lib/db';
import {
  TEST_ACCOUNT_LEASE_PURPOSES,
  type TestAccountLeasePurpose,
  testAccountLeases,
} from '@/lib/db/schema/test-account-leases';
import { env } from '@/lib/env-server';
import { newProdcertUserEmail } from '@/lib/synthetic/prodcert-identities';

/**
 * The test-account lease service (Tim, 2026-11-28). The only way an agent
 * gets a production test account that is cleaned up for it:
 *
 *   1. `createTestAccountLease` mints a fresh address itself (the caller
 *      never names one), and records owner, run, purpose and expiry.
 *   2. The agent signs up with that address through the normal email-code
 *      flow, like any production certification walk.
 *   3. When done, the agent may `releaseTestAccountLease` with the release
 *      token only it was given. Release moves the expiry to now; it deletes
 *      nothing.
 *   4. The cleanup job (`dogfood-tmp-cleanup.ts`, family `leased`) removes
 *      the account once the lease has expired.
 *
 * So an agent can ask for its own account to go, but only the tested job
 * deletes, and only accounts that a lease made.
 */

export const TEST_ACCOUNT_LEASE_DEFAULT_TTL_HOURS = 24;
export const TEST_ACCOUNT_LEASE_MAX_TTL_HOURS = 7 * 24;
/** Open leases allowed at once, so a runaway loop cannot mint accounts without end. */
export const TEST_ACCOUNT_LEASE_MAX_OPEN = 100;

const OWNER_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/u;
const RUN_PATTERN = /^[A-Za-z0-9._-]{1,64}$/u;
const LEASE_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const RELEASE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/u;
const HOUR_MS = 60 * 60 * 1000;

export interface CreateTestAccountLeaseInput {
  readonly owner: string;
  readonly runId: string;
  readonly purpose?: TestAccountLeasePurpose;
  readonly ttlHours?: number;
  readonly inbox?: boolean;
  readonly now?: Date;
}

export type CreateTestAccountLeaseResult =
  | {
      readonly ok: true;
      readonly leaseId: string;
      readonly email: string;
      readonly expiresAt: string;
      /** Shown once; only its hash is stored. Needed to release the lease. */
      readonly releaseToken: string;
    }
  | {
      readonly ok: false;
      readonly reason: 'invalid_input' | 'too_many_open_leases';
    };

export type ReleaseTestAccountLeaseResult =
  | { readonly ok: true; readonly leaseId: string; readonly expiresAt: string }
  | { readonly ok: false; readonly reason: 'not_found' };

export function hashReleaseToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** A fresh prodcert-run address (`browse-ready+synthetic-prodcert-l<hex>@jov.ie`). */
export function mintTestAccountLeaseEmail(): string {
  return newProdcertUserEmail(`l${randomBytes(10).toString('hex')}`);
}

export function isValidLeaseOwner(owner: unknown): owner is string {
  return typeof owner === 'string' && OWNER_PATTERN.test(owner);
}

export function isValidLeaseRunId(runId: unknown): runId is string {
  return typeof runId === 'string' && RUN_PATTERN.test(runId);
}

export async function createTestAccountLease(
  db: DbOrTransaction,
  input: CreateTestAccountLeaseInput
): Promise<CreateTestAccountLeaseResult> {
  const domain = env.INBOX_DELIVERY_DOMAIN ?? 'inbound.jov.ie';
  if (
    input.inbox &&
    domain !== 'inbound.jov.ie' &&
    domain !== 'notify.jov.ie'
  ) {
    return { ok: false, reason: 'invalid_input' };
  }
  const purpose = input.purpose ?? 'walk';
  const ttlHours = input.ttlHours ?? TEST_ACCOUNT_LEASE_DEFAULT_TTL_HOURS;
  if (
    !isValidLeaseOwner(input.owner) ||
    (input.inbox &&
      (input.owner !== 'inbox-delivery' ||
        purpose !== 'walk' ||
        ttlHours < 1)) ||
    !isValidLeaseRunId(input.runId) ||
    !TEST_ACCOUNT_LEASE_PURPOSES.includes(purpose) ||
    !Number.isFinite(ttlHours) ||
    ttlHours <= 0 ||
    ttlHours > TEST_ACCOUNT_LEASE_MAX_TTL_HOURS
  ) {
    return { ok: false, reason: 'invalid_input' };
  }

  const [open] = await db
    .select({ value: count() })
    .from(testAccountLeases)
    .where(isNull(testAccountLeases.closedAt));
  if ((open?.value ?? 0) >= TEST_ACCOUNT_LEASE_MAX_OPEN) {
    return { ok: false, reason: 'too_many_open_leases' };
  }

  const now = input.now ?? new Date();
  const expiresAt = new Date(now.getTime() + ttlHours * HOUR_MS);
  const releaseToken = randomBytes(32).toString('base64url');
  const email = input.inbox
    ? `signup+synthetic-canary-${randomBytes(10).toString('hex')}@${domain}`
    : mintTestAccountLeaseEmail();
  const [row] = await db
    .insert(testAccountLeases)
    .values({
      email,
      owner: input.owner,
      runId: input.runId,
      purpose,
      releaseTokenHash: hashReleaseToken(releaseToken),
      createdAt: now,
      expiresAt,
    })
    .returning({ id: testAccountLeases.id });
  if (!row) throw new Error('Test-account lease insert returned no row.');
  return {
    ok: true,
    leaseId: row.id,
    email,
    expiresAt: expiresAt.toISOString(),
    releaseToken,
  };
}

/**
 * Owner-only early release: needs the lease id and the release token handed
 * out at creation. Moves the expiry to now (never later) so the next cleanup
 * run removes the account. A wrong, unknown, released or closed lease is
 * the same `not_found`.
 */
export async function releaseTestAccountLease(
  db: DbOrTransaction,
  input: { leaseId: string; releaseToken: string; now?: Date }
): Promise<ReleaseTestAccountLeaseResult> {
  if (
    !LEASE_ID_PATTERN.test(input.leaseId) ||
    !RELEASE_TOKEN_PATTERN.test(input.releaseToken)
  ) {
    return { ok: false, reason: 'not_found' };
  }
  const now = input.now ?? new Date();
  const [lease] = await db
    .select({
      id: testAccountLeases.id,
      releaseTokenHash: testAccountLeases.releaseTokenHash,
    })
    .from(testAccountLeases)
    .where(
      and(
        eq(testAccountLeases.id, input.leaseId),
        isNull(testAccountLeases.closedAt),
        isNull(testAccountLeases.releasedAt)
      )
    )
    .limit(1);
  const given = Buffer.from(hashReleaseToken(input.releaseToken));
  const stored = Buffer.from(lease?.releaseTokenHash ?? '');
  if (
    !lease ||
    given.length !== stored.length ||
    !timingSafeEqual(given, stored)
  ) {
    return { ok: false, reason: 'not_found' };
  }
  const [released] = await db
    .update(testAccountLeases)
    .set({
      releasedAt: now,
      expiresAt: drizzleSql`least(${testAccountLeases.expiresAt}, greatest(${testAccountLeases.createdAt}, ${now}))`,
    })
    .where(
      and(
        eq(testAccountLeases.id, lease.id),
        eq(testAccountLeases.releaseTokenHash, lease.releaseTokenHash),
        isNull(testAccountLeases.closedAt),
        isNull(testAccountLeases.releasedAt)
      )
    )
    .returning({
      id: testAccountLeases.id,
      expiresAt: testAccountLeases.expiresAt,
    });
  if (!released) return { ok: false, reason: 'not_found' };
  return {
    ok: true,
    leaseId: released.id,
    expiresAt: released.expiresAt.toISOString(),
  };
}

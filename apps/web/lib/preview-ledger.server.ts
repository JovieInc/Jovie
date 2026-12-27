import 'server-only';
import { createHash } from 'node:crypto';
import { sql as drizzleSql, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { baVerifications } from '@/lib/db/schema/better-auth';

/**
 * Shared, expiring counters and single-use claims for staging, in its own
 * Postgres (JOV-18213).
 *
 * Staging's Upstash database allows 500,000 requests a month. Our own tests
 * spent all of them on Dec 27, and every mandatory limit then refused, which
 * held each release. Memory is not a substitute: two server instances do not
 * share it, so a single-use token would pass twice. One row per key, changed
 * by one statement, holds across instances.
 *
 * `selectRedisStore` sets `previewLedger` for a Vercel preview only.
 * Production never reaches this module.
 *
 * Rows live in `ba_verifications` (id, value, expiry). Better Auth deletes
 * expired rows there on its own, and the prefix keeps these apart from codes.
 */
const PREFIX = 'preview-ledger:';

/** Keys can hold an IP address or a user id, so only a digest is stored. */
function rowId(key: string): string {
  return PREFIX + createHash('sha256').update(key).digest('hex');
}

function expiry(ttlSeconds: number): Date {
  return new Date(Date.now() + ttlSeconds * 1000);
}

/** True for exactly one caller per key, across every server instance. */
export async function claimOnce(
  key: string,
  ttlSeconds: number
): Promise<boolean> {
  const id = rowId(key);
  const rows = await db
    .insert(baVerifications)
    .values({
      id,
      identifier: id,
      value: 'claimed',
      expiresAt: expiry(ttlSeconds),
    })
    .onConflictDoNothing()
    .returning({ id: baVerifications.id });
  return rows.length === 1;
}

/**
 * Adds `amount` when the total stays within `max`, in one statement. Returns
 * the new total, or null when it was refused and nothing was added.
 */
export async function addWithin(
  key: string,
  amount: number,
  max: number,
  ttlSeconds: number
): Promise<number | null> {
  if (amount > max) return null;
  const id = rowId(key);
  const next = drizzleSql`(${baVerifications.value})::numeric + ${String(amount)}::numeric`;
  const rows = await db
    .insert(baVerifications)
    .values({
      id,
      identifier: id,
      value: String(amount),
      expiresAt: expiry(ttlSeconds),
    })
    .onConflictDoUpdate({
      target: baVerifications.id,
      set: { value: drizzleSql`(${next})::text`, updatedAt: new Date() },
      setWhere: drizzleSql`${next} <= ${String(max)}::numeric`,
    })
    .returning({ value: baVerifications.value });
  return rows[0] ? Number(rows[0].value) : null;
}

/** Takes back what one earlier `addWithin` added. Never goes below zero. */
export async function giveBack(key: string, amount: number): Promise<void> {
  await db
    .update(baVerifications)
    .set({
      value: drizzleSql`greatest((${baVerifications.value})::numeric - ${String(amount)}::numeric, 0)::text`,
    })
    .where(eq(baVerifications.id, rowId(key)));
}

export async function readTotal(key: string): Promise<number> {
  const [row] = await db
    .select({ value: baVerifications.value })
    .from(baVerifications)
    .where(eq(baVerifications.id, rowId(key)))
    .limit(1);
  return row ? Number(row.value) : 0;
}

/** Proves what the staging walk needs: a shared count and a single claim. */
export async function probePreviewLedger(): Promise<{
  readonly status: 'healthy';
  readonly latencyMs: number;
}> {
  const startedAt = Date.now();
  const key = `probe:${crypto.randomUUID()}`;
  const first = await claimOnce(`${key}:claim`, 60);
  const second = await claimOnce(`${key}:claim`, 60);
  const counted = await addWithin(`${key}:count`, 1, 1, 60);
  const refused = await addWithin(`${key}:count`, 1, 1, 60);
  if (!first || second || counted !== 1 || refused !== null) {
    throw new Error('Preview ledger does not hold a claim or a limit');
  }
  return { status: 'healthy', latencyMs: Date.now() - startedAt };
}

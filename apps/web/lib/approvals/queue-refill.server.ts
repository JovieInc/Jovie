import 'server-only';

import { and, sql as drizzleSql, eq, inArray, isNull } from 'drizzle-orm';
import type { DbOrTransaction } from '@/lib/db';
import {
  approvalQueueEvents as events,
  approvalRefillLeases as leases,
} from '@/lib/db/schema/approval-queue';
import { APPROVAL_LEASE_MS, type RefillLease } from './queue-types';

function owned({ key, owner }: RefillLease) {
  return and(
    eq(leases.queueKey, key),
    eq(leases.owner, owner),
    drizzleSql`${leases.expiresAt} > clock_timestamp()`
  );
}

function pending(key: string) {
  return and(
    eq(events.queueKey, key),
    eq(events.type, 'ovie.queue.action'),
    isNull(events.refilledAt)
  );
}

// Lock through the item write. A paused worker cannot reconcile a stale
// snapshot after another instance takes over, even if that run already ended.
export async function fenceRefill(tx: DbOrTransaction, lease: RefillLease) {
  const [row] = await tx
    .select({ owner: leases.owner })
    .from(leases)
    .where(owned(lease))
    .for('update');
  if (!row) throw new Error('Refill lease lost');
}

export async function claimRefill(
  tx: DbOrTransaction,
  { key, owner }: RefillLease
) {
  const expiresAt = drizzleSql`clock_timestamp() + ${APPROVAL_LEASE_MS.default} * interval '1 millisecond'`;
  const [claimed] = await tx
    .insert(leases)
    .values({ queueKey: key, owner, expiresAt })
    .onConflictDoUpdate({
      target: leases.queueKey,
      set: { owner, expiresAt },
      setWhere: drizzleSql`${leases.expiresAt} <= clock_timestamp()`,
    })
    .returning({ owner: leases.owner });
  if (!claimed) return null;
  const rows = await tx
    .select({ id: events.id })
    .from(events)
    .where(pending(key));
  return rows.map(row => row.id);
}

export async function finishRefill(
  tx: DbOrTransaction,
  lease: RefillLease,
  completed: string[] | null
) {
  const [released] = await tx
    .delete(leases)
    .where(owned(lease))
    .returning({ owner: leases.owner });
  if (!released || !completed) return false;
  if (completed.length) {
    await tx
      .update(events)
      .set({ refilledAt: drizzleSql`clock_timestamp()` })
      .where(and(pending(lease.key), inArray(events.id, completed)));
  }
  const [more] = await tx
    .select({ id: events.id })
    .from(events)
    .where(pending(lease.key))
    .limit(1);
  return Boolean(more);
}

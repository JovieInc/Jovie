import 'server-only';

import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { PRODCERT_RETURNING_CANARY_EMAIL } from '@/lib/synthetic/prodcert-identities';
import { TELEPROMPTER_TAKES_ROOT } from './contract';
import { TeleprompterTakeError } from './errors';
import { listTakeObjects, type StoredTakeObject } from './storage';

const DAY_MS = 86_400_000;

export interface TakeUsage {
  readonly owners: number;
  readonly ownersWithRepeatTakes: number;
  readonly takes: number;
  readonly takesLast7Days: number;
  readonly takesLast30Days: number;
  readonly ownersLast7Days: number;
  readonly ownersLast30Days: number;
  readonly lastTakeAt: string | null;
}

/**
 * Counts saved takes, leaving out one owner. A take is saved once its record
 * exists, and is dated by its video because keeping a take rewrites the record.
 */
export function summarizeTakeUsage(
  objects: readonly StoredTakeObject[],
  excludedOwnerId: string,
  now = Date.now()
): TakeUsage {
  const videoUploadedAt = new Map<string, number>();
  const records = new Map<string, { owner: string; at: number }>();
  for (const { key, uploadedAt } of objects) {
    const owner = key.slice(TELEPROMPTER_TAKES_ROOT.length).split('/')[0];
    if (!owner || owner === excludedOwnerId) continue;
    const takeKey = key.replace(/\.[^./]+$/, '');
    if (key.endsWith('.json')) {
      records.set(takeKey, { owner, at: uploadedAt.getTime() });
    } else {
      videoUploadedAt.set(takeKey, uploadedAt.getTime());
    }
  }

  const timesByOwner = new Map<string, number[]>();
  for (const [takeKey, { owner, at }] of records) {
    const times = timesByOwner.get(owner) ?? [];
    times.push(videoUploadedAt.get(takeKey) ?? at);
    timesByOwner.set(owner, times);
  }
  const owners = [...timesByOwner.values()];
  const all = owners.flat();
  const isWithin = (days: number) => (at: number) => now - at <= days * DAY_MS;
  return {
    owners: owners.length,
    ownersWithRepeatTakes: owners.filter(times => times.length > 1).length,
    takes: all.length,
    takesLast7Days: all.filter(isWithin(7)).length,
    takesLast30Days: all.filter(isWithin(30)).length,
    ownersLast7Days: owners.filter(times => times.some(isWithin(7))).length,
    ownersLast30Days: owners.filter(times => times.some(isWithin(30))).length,
    lastTakeAt: all.length
      ? new Date(all.reduce((a, b) => Math.max(a, b))).toISOString()
      : null,
  };
}

/** Totals only: no owner id, title or key leaves this function. */
export async function readTakeUsage(): Promise<TakeUsage> {
  const [smokeAccount] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, PRODCERT_RETURNING_CANARY_EMAIL))
    .limit(1);
  // Without the id, test recordings would be counted as creators' takes.
  if (!smokeAccount) {
    throw new TeleprompterTakeError('take-usage-smoke-account-missing', 503);
  }

  const objects: StoredTakeObject[] = [];
  let cursor: string | undefined;
  do {
    const page = await listTakeObjects({
      prefix: TELEPROMPTER_TAKES_ROOT,
      ...(cursor ? { cursor } : {}),
    });
    objects.push(...page.objects);
    cursor = page.cursor;
  } while (cursor);
  return summarizeTakeUsage(objects, smokeAccount.id);
}

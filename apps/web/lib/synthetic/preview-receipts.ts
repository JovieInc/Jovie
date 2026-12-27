import 'server-only';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { baVerifications } from '@/lib/db/schema/better-auth';
import {
  probeRedisOperability,
  RedisOperabilityError,
  type RedisOperabilityResult,
} from '@/lib/redis-operability';

// Namespaced, expiring verification records. The primary key arbitrates
// concurrent consumers across preview instances without a read/write race.
export async function claimPreviewReceipt(
  id: string,
  ttlSeconds: number
): Promise<boolean> {
  const rows = await db
    .insert(baVerifications)
    .values({
      id,
      identifier: id,
      value: 'claimed',
      expiresAt: new Date(Date.now() + ttlSeconds * 1000),
    })
    .onConflictDoNothing()
    .returning({ id: baVerifications.id });
  return rows.length === 1;
}

// The scripted reset preflight can be retried on a different instance.
// Never report success for an incomplete or failed probe.
export async function probePreviewOnce(
  deployment: string | undefined
): Promise<RedisOperabilityResult> {
  if (!deployment) throw new RedisOperabilityError('not_configured');
  const id = `synthetic-probe:${deployment}`;
  const match = eq(baVerifications.id, id);
  if (await claimPreviewReceipt(id, 30 * 86400)) {
    const result = await probeRedisOperability({ deployProbe: true });
    await db
      .update(baVerifications)
      .set({ value: String(result.latencyMs) })
      .where(match);
    return result;
  }
  const [receipt] = await db
    .select({ value: baVerifications.value })
    .from(baVerifications)
    .where(match)
    .limit(1);
  const latencyMs = Number(receipt?.value);
  if (!Number.isFinite(latencyMs))
    throw new RedisOperabilityError('unavailable');
  return { status: 'healthy', latencyMs };
}

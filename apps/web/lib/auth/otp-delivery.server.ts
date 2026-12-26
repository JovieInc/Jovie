import 'server-only';
import { randomUUID } from 'node:crypto';
import {
  and,
  desc,
  sql as drizzleSql,
  eq,
  gte,
  isNotNull,
  lte,
  or,
} from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { webhookEvents } from '@/lib/db/schema/suppression';
import { testAccountLeases } from '@/lib/db/schema/test-account-leases';
import { env } from '@/lib/env-server';
import { captureCriticalError } from '@/lib/error-tracking';
import {
  type Attempt,
  deliverySummary,
  type otpReceipt,
  reconcileRepair,
} from './otp-delivery';
import { repairClient } from './otp-repair.server';

const PROVIDER = 'auth-otp';
export function trackingEnabled() {
  return (
    env.VERCEL_ENV === 'production' && env.AUTH_OTP_DELIVERY_ENABLED === 'true'
  );
}

// Use a separate provider namespace in the existing durable event ledger.
// A request exists before a webhook can race the send API response.
export async function beginOtpDelivery(requestedAt: number) {
  const requestId = randomUUID();
  try {
    await db.insert(webhookEvents).values({
      provider: PROVIDER,
      eventType: 'otp.requested',
      eventId: requestId,
      processed: true,
      processedAt: new Date(),
      payload: { requestId, requestedAt },
    });
  } catch {
    // Telemetry failures must be visible without preventing sign-in.
    await captureCriticalError(
      'OTP delivery ledger unavailable',
      new Error('Request write failed')
    ).catch(() => undefined);
  }
  return requestId;
}

async function patch(
  requestId: string,
  key: string,
  values: Record<string, unknown>
) {
  const p = webhookEvents.payload;
  // First signed observation wins per kind, regardless of retry order.
  const rows = await db
    .update(webhookEvents)
    .set({
      payload: drizzleSql`case when ${p} ? ${key} then ${p} else ${p} || ${JSON.stringify(values)}::jsonb end`,
    })
    .where(
      and(
        eq(webhookEvents.provider, PROVIDER),
        eq(webhookEvents.eventId, requestId)
      )
    )
    .returning({ payload: p });
  if (!rows.length) throw new Error('Missing OTP request');
  return rows[0].payload;
}

export async function recordSendFailure(requestId: string) {
  await patch(requestId, 'failed', { failed: true }).catch(async () => {
    await captureCriticalError(
      'OTP delivery ledger unavailable',
      new Error('Failure write failed')
    ).catch(() => undefined);
  });
}

export async function recordOtpReport(
  type: string,
  receipt: NonNullable<ReturnType<typeof otpReceipt>>,
  receivedAt: number
) {
  if (!receipt.requestId || receipt.at === null)
    throw new Error('Unmatched OTP report');
  const key =
    type === 'email.delivered'
      ? 'deliveredAt'
      : type === 'email.bounced'
        ? 'bouncedAt'
        : type === 'email.delivery_delayed'
          ? 'delayedAt'
          : null;
  if (!key) return;
  const row = await patch(receipt.requestId, key, {
    [key]: receipt.at,
    messageId: receipt.messageId,
    ...(key === 'deliveredAt' ? { reportedAt: receivedAt } : {}),
  });
  if (key === 'deliveredAt') {
    console.info('[auth] otp delivery', {
      deliveryMs: Number(row.deliveredAt) - Number(row.requestedAt),
    });
  }
}

const attemptSchema = z.object({
  requestId: z.string().uuid(),
  requestedAt: z.number(),
  deliveredAt: z.number().optional(),
  reportedAt: z.number().optional(),
  delayedAt: z.number().optional(),
  bouncedAt: z.number().optional(),
  failed: z.boolean().optional(),
});

function parseAttempt(payload: unknown): Attempt {
  const parsed = attemptSchema.safeParse(payload);
  if (!parsed.success) throw new Error('Invalid OTP delivery record');
  return parsed.data;
}

export async function reconcileOtpDelivery() {
  if (!trackingEnabled()) return { skipped: true };
  const now = Date.now();
  const rows = await db
    .select({ payload: webhookEvents.payload })
    .from(webhookEvents)
    .where(
      and(
        eq(webhookEvents.provider, PROVIDER),
        gte(webhookEvents.createdAt, new Date(now - 86400000))
      )
    );
  const summary = deliverySummary(
    rows.map(r => parseAttempt(r.payload)),
    now
  );
  // Only a successful fresh session releases an inbox lease. A killed
  // runner also leaves evidence. Ignore in-flight runs for the five-minute
  // walk budget. The walk itself enforces 120s from OTP request.
  const leases = testAccountLeases;
  const [last] = await db
    .select({ createdAt: leases.createdAt, releasedAt: leases.releasedAt })
    .from(leases)
    .where(
      and(
        eq(leases.owner, 'inbox-delivery'),
        eq(leases.purpose, 'walk'),
        or(
          isNotNull(leases.releasedAt),
          lte(leases.createdAt, new Date(now - 300_000))
        )
      )
    )
    .orderBy(desc(leases.createdAt))
    .limit(1);
  const proof = !last
    ? 'none'
    : last.releasedAt &&
        last.releasedAt.getTime() - last.createdAt.getTime() <= 300_000
      ? 'delivered'
      : 'failed';
  // Neither path can clear the other's active failure.
  const combined = { ...summary, proof };
  if (proof === 'failed' || summary.latest === 'none') combined.latest = proof;
  const repair = await reconcileRepair(combined, repairClient(combined));
  return { ...summary, proof, repair };
}

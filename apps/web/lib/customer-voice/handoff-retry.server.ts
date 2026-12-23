import 'server-only';

import { randomUUID } from 'node:crypto';

import { and, sql as drizzleSql, eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { feedbackItems } from '@/lib/db/schema/feedback';
import { fetchSummerShadow } from '@/lib/ovie/summer-shadow-client';
import { logger } from '@/lib/utils/logger';
import {
  ALERT_CALL_BUDGET_MS,
  CLAIM_LEASE_MS,
  type HandoffAcceptanceRecord,
  type HandoffCandidate,
  type HandoffClaim,
  type HandoffRetryState,
  parseSummerPayload,
  readHandoffRetry,
  type SummerHttpResult,
  type UnconfirmedAlertEmail,
  type UnconfirmedAlertResult,
} from './handoff-retry';
import { runCustomerVoiceHandoffRetry } from './handoff-retry-run';
import { customerVoiceSignatureHeaders } from './signature';

const LOOKBACK_MS = 7 * 24 * 60 * 60 * 1000;
const QUERY_HEADROOM_MS = 10_000;
const CANDIDATE_LIMIT = 20;

/**
 * Swap this one function when the alert route is chosen. It matches
 * sendEmail's result: success false for a suppressed, paused, or rate-limited
 * send, and it must not throw. Do not add a recipient or a stream here.
 */
export async function sendUnconfirmedDeliveryAlert(
  _email: UnconfirmedAlertEmail
): Promise<UnconfirmedAlertResult> {
  return { success: false, error: 'alert-route-not-configured' };
}

export async function customerVoiceHandoffRetryCronJob(input: {
  readonly now: Date;
  readonly remainingMs: number;
}): Promise<Record<string, unknown>> {
  if (process.env.VERCEL_ENV !== 'production') {
    return {
      skipped: true,
      reason: 'not-production',
      summerCalls: 0,
      alertCalls: 0,
    };
  }
  // The pool statement timeout is 8s. Do not start a scan the shared 60s job
  // cannot absorb, and never start a Summer call without 45s left.
  if (input.remainingMs < ALERT_CALL_BUDGET_MS + QUERY_HEADROOM_MS) {
    return { skipped: true, reason: 'budget', summerCalls: 0, alertCalls: 0 };
  }
  const receipt = await runCustomerVoiceHandoffRetry({
    now: input.now,
    remainingMs: input.remainingMs,
    isProduction: true,
    newToken: randomUUID,
    listCandidates: () => listHandoffCandidates(input.now),
    claim: (id, claim) => claimHandoff(id, claim, input.now),
    commit: (id, token, retry, acceptance) =>
      commitHandoff(id, token, retry, input.now, acceptance),
    sendToSummer: sendSavedBody,
    sendAlert: sendUnconfirmedDeliveryAlert,
  });
  logger.info('[customer-voice] handoff retry', {
    action: receipt.action,
    reason: receipt.reason,
    id: receipt.id ?? null,
    summerCalls: receipt.summerCalls,
    alertCalls: receipt.alertCalls,
  });
  return { ...receipt };
}

export async function listHandoffCandidates(
  now: Date
): Promise<HandoffCandidate[]> {
  const cutoff = new Date(now.getTime() - LOOKBACK_MS);
  const rows = await db
    .select({
      id: feedbackItems.id,
      source: feedbackItems.source,
      message: feedbackItems.message,
      context: feedbackItems.context,
      updatedAt: feedbackItems.updatedAt,
    })
    .from(feedbackItems)
    .where(
      and(
        drizzleSql`${feedbackItems.context}->'customerVoice'->>'handoffEligible' = 'true'`,
        drizzleSql`${feedbackItems.updatedAt} >= ${cutoff}`,
        drizzleSql`coalesce(${feedbackItems.context}->'customerVoice'->>'test', 'false') <> 'true'`,
        drizzleSql`${feedbackItems.context}->'customerVoice'->'retry'->>'acceptedStatus' IS NULL`,
        drizzleSql`${feedbackItems.context}->'customerVoice'->'retry'->'alert'->>'sentAt' IS NULL`
      )
    )
    .orderBy(feedbackItems.updatedAt)
    .limit(CANDIDATE_LIMIT);
  return rows.flatMap(row => {
    const candidate = toCandidate(row);
    return candidate ? [candidate] : [];
  });
}

export async function claimHandoff(
  id: string,
  claim: HandoffClaim,
  now: Date
): Promise<HandoffCandidate | null> {
  const staleBefore = new Date(now.getTime() - CLAIM_LEASE_MS).toISOString();
  // jsonb_set does not create a missing parent. A listed row can lack retry
  // (the marker is set, the attempt object is not), and that path alerts.
  const [row] = await db
    .update(feedbackItems)
    .set({
      context: drizzleSql`jsonb_set(
        jsonb_set(
          ${feedbackItems.context},
          '{customerVoice,retry}',
          coalesce(${feedbackItems.context}->'customerVoice'->'retry', '{}'::jsonb),
          true
        ),
        '{customerVoice,retry,claim}',
        ${JSON.stringify(claim)}::jsonb,
        true
      )`,
      updatedAt: now,
    })
    .where(
      and(
        eq(feedbackItems.id, id),
        drizzleSql`${feedbackItems.context}->'customerVoice'->>'handoffEligible' = 'true'`,
        drizzleSql`coalesce(${feedbackItems.context}->'customerVoice'->>'test', 'false') <> 'true'`,
        drizzleSql`${feedbackItems.context}->'customerVoice'->'retry'->>'acceptedStatus' IS NULL`,
        drizzleSql`${feedbackItems.context}->'customerVoice'->'retry'->'alert'->>'sentAt' IS NULL`,
        drizzleSql`(
          ${feedbackItems.context}->'customerVoice'->'retry'->'claim' IS NULL
          OR ${feedbackItems.context}->'customerVoice'->'retry'->'claim' = 'null'::jsonb
          OR (${feedbackItems.context}->'customerVoice'->'retry'->'claim'->>'claimedAt')::timestamptz <= ${staleBefore}::timestamptz
        )`
      )
    )
    .returning({
      id: feedbackItems.id,
      source: feedbackItems.source,
      message: feedbackItems.message,
      context: feedbackItems.context,
      updatedAt: feedbackItems.updatedAt,
    });
  if (!row) return null;
  return (
    toCandidate(row) ?? {
      id: row.id,
      source: row.source,
      message: row.message,
      replyTo: null,
      capturedAt: now.toISOString(),
      customerVoice: {
        handoffEligible: true,
        test: false,
        channel: 'unknown',
        urgent: false,
        retry: null,
      },
    }
  );
}

export async function commitHandoff(
  id: string,
  token: string,
  retry: HandoffRetryState,
  now: Date,
  acceptance?: HandoffAcceptanceRecord
): Promise<boolean> {
  const voicePatch = {
    ...(acceptance?.code ? { code: acceptance.code } : {}),
    ...(acceptance?.delivery ? { delivery: acceptance.delivery } : {}),
    retry,
  };
  const stages = acceptance?.stages ?? {};
  const [row] = await db
    .update(feedbackItems)
    .set({
      context: acceptance
        ? drizzleSql`jsonb_set(
            ${feedbackItems.context},
            '{customerVoice}',
            (coalesce(${feedbackItems.context}->'customerVoice', '{}'::jsonb) || ${JSON.stringify(voicePatch)}::jsonb)
              || jsonb_build_object('stages', ${JSON.stringify(stages)}::jsonb || coalesce(${feedbackItems.context}->'customerVoice'->'stages', '{}'::jsonb)),
            true
          )`
        : drizzleSql`jsonb_set(${feedbackItems.context}, '{customerVoice,retry}', ${JSON.stringify(retry)}::jsonb, true)`,
      updatedAt: now,
    })
    .where(
      and(
        eq(feedbackItems.id, id),
        drizzleSql`${feedbackItems.context}->'customerVoice'->'retry'->'claim'->>'token' = ${token}`
      )
    )
    .returning({ id: feedbackItems.id });
  return Boolean(row);
}

async function sendSavedBody(body: string): Promise<SummerHttpResult> {
  const response = await fetchSummerShadow('/ovie/v1/customer-voice/events', {
    method: 'POST',
    body,
    headers: customerVoiceSignatureHeaders(body),
  });
  const parsed = await response.json().catch(() => null);
  return {
    httpOk: response.ok,
    httpStatus: response.status,
    result: parseSummerPayload(parsed),
  };
}

function toCandidate(row: {
  readonly id: string;
  readonly source: string;
  readonly message: string;
  readonly context: unknown;
  readonly updatedAt: Date;
}): HandoffCandidate | null {
  if (!isRecord(row.context) || !isRecord(row.context.customerVoice))
    return null;
  const voice = row.context.customerVoice;
  if (voice.handoffEligible !== true) return null;
  const stages = isRecord(voice.stages) ? voice.stages : {};
  const capturedAt =
    typeof stages.captured === 'string'
      ? stages.captured
      : row.updatedAt.toISOString();
  return {
    id: row.id,
    source: row.source,
    message: row.message,
    replyTo: typeof voice.replyTo === 'string' ? voice.replyTo : null,
    capturedAt,
    customerVoice: {
      handoffEligible: true,
      test: voice.test === true,
      channel: typeof voice.channel === 'string' ? voice.channel : 'unknown',
      urgent: voice.urgent === true,
      retry: readHandoffRetry(voice.retry),
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

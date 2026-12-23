/**
 * Retry a saved customer-voice handoff Summer has not accepted.
 *
 * The capture attempt is try 1. A later run may resend that same body at most
 * three times, and only on the Pacific day of the first try. Summer dedupes
 * by id per Pacific day, so a resend after midnight could text Tim twice.
 * Those rows, a duplicate-suppression answer, and a third failed resend go
 * to one unconfirmed alert instead. The alert is a sendEmail-shaped result.
 * This module does not choose a recipient, a stream, or a provider.
 */

export const MAX_RESENDS = 3;
export const MAX_SUMMER_ATTEMPTS = 1 + MAX_RESENDS;
export const RESEND_AFTER_MS = 10 * 60 * 1000;
export const SUMMER_CALL_BUDGET_MS = 45_000;
export const ALERT_CALL_BUDGET_MS = 5_000;
export const CLAIM_LEASE_MS = 2 * 60 * 1000;

const PACIFIC = 'America/Los_Angeles';
const ACCEPTED_STATUSES = ['pinged', 'digested', 'replay'] as const;

export type SummerAcceptedStatus = (typeof ACCEPTED_STATUSES)[number];

export type HandoffStopReason =
  | 'duplicate'
  | 'pacific_day'
  | 'exhausted'
  | 'missing-body';

export type HandoffClaim = {
  readonly token: string;
  readonly purpose: 'resend' | 'alert';
  readonly claimedAt: string;
};

export type HandoffRetryState = {
  readonly firstAttemptAt: string;
  readonly pacificDay: string;
  readonly attempts: number;
  readonly lastAttemptAt: string;
  readonly requestBody: string;
  readonly acceptedStatus?: SummerAcceptedStatus;
  readonly acceptedAt?: string;
  readonly stopReason?: HandoffStopReason;
  readonly claim: HandoffClaim | null;
  readonly alert: {
    readonly attempts: number;
    readonly sentAt?: string;
    readonly lastError?: string;
  };
};

export type SummerResultBody = {
  readonly status?: string;
  readonly code?: string;
  readonly reason?: string;
  readonly delivery?: string;
  readonly pingedAt?: string;
};

export type SummerHttpResult = {
  readonly httpOk: boolean;
  readonly httpStatus: number;
  readonly result: SummerResultBody | null;
};

export type ClassifiedSummerAnswer =
  | {
      readonly kind: 'accepted';
      readonly status: SummerAcceptedStatus;
      readonly code?: string;
      readonly delivery?: string;
      readonly pingedAt?: string;
    }
  | { readonly kind: 'duplicate' }
  | { readonly kind: 'retryable'; readonly reason: string };

export type UnconfirmedAlertEmail = {
  readonly subject: string;
  readonly text: string;
  readonly html: string;
  readonly idempotencyKey: string;
};

export type UnconfirmedAlertResult = {
  readonly success: boolean;
  readonly messageId?: string;
  readonly error?: string;
};

export type HandoffCandidate = {
  readonly id: string;
  readonly source: string;
  readonly message: string;
  readonly replyTo: string | null;
  readonly capturedAt: string;
  readonly customerVoice: {
    readonly handoffEligible: boolean;
    readonly test: boolean;
    readonly channel: string;
    readonly urgent: boolean;
    readonly retry: HandoffRetryState | null;
  };
};

export type HandoffDecision =
  | {
      readonly kind: 'skip';
      readonly reason:
        | 'not-eligible'
        | 'test'
        | 'accepted'
        | 'alert-sent'
        | 'claimed'
        | 'waiting'
        | 'budget'
        | 'malformed';
    }
  | { readonly kind: 'resend' }
  | { readonly kind: 'alert'; readonly reason: HandoffStopReason };

export type HandoffRunReceipt = {
  readonly action:
    | 'skipped'
    | 'resent'
    | 'accepted'
    | 'alerted'
    | 'alert-failed';
  readonly reason: string;
  readonly id?: string;
  readonly summerCalls: number;
  readonly alertCalls: number;
};

export type HandoffRetryDeps = {
  readonly now: Date;
  readonly remainingMs: number;
  readonly isProduction: boolean;
  readonly newToken: () => string;
  readonly listCandidates: () => Promise<readonly HandoffCandidate[]>;
  readonly claim: (
    id: string,
    claim: HandoffClaim
  ) => Promise<HandoffCandidate | null>;
  readonly commit: (
    id: string,
    token: string,
    retry: HandoffRetryState
  ) => Promise<boolean>;
  readonly sendToSummer: (body: string) => Promise<SummerHttpResult>;
  readonly sendAlert: (
    email: UnconfirmedAlertEmail
  ) => Promise<UnconfirmedAlertResult>;
};

type CaptureSettlement = {
  readonly retry: HandoffRetryState;
  readonly accepted: boolean;
  readonly acceptedStatus?: SummerAcceptedStatus;
  readonly pingedAt?: string;
  readonly code?: string;
  readonly delivery?: string;
  readonly error?: string;
  readonly at: Date;
};

export function pacificDay(at: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: PACIFIC,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(at);
  const year = parts.find(part => part.type === 'year')?.value;
  const month = parts.find(part => part.type === 'month')?.value;
  const day = parts.find(part => part.type === 'day')?.value;
  if (!year || !month || !day) throw new Error('pacific-day-unavailable');
  return `${year}-${month}-${day}`;
}

export function beginHandoffAttempt(
  at: Date,
  requestBody: string
): HandoffRetryState {
  const iso = at.toISOString();
  return {
    firstAttemptAt: iso,
    pacificDay: pacificDay(at),
    attempts: 1,
    lastAttemptAt: iso,
    requestBody,
    claim: null,
    alert: { attempts: 0 },
  };
}

export function parseSummerPayload(body: unknown): SummerResultBody | null {
  if (!isRecord(body) || !isRecord(body.result)) return null;
  const result = body.result;
  return {
    ...(typeof result.status === 'string' ? { status: result.status } : {}),
    ...(typeof result.code === 'string' ? { code: result.code } : {}),
    ...(typeof result.reason === 'string' ? { reason: result.reason } : {}),
    ...(typeof result.delivery === 'string'
      ? { delivery: result.delivery }
      : {}),
    ...(typeof result.pingedAt === 'string'
      ? { pingedAt: result.pingedAt }
      : {}),
  };
}

export function classifySummerAnswer(
  http: SummerHttpResult
): ClassifiedSummerAnswer {
  const result = http.result;
  if (result && isDuplicateSuppression(result)) return { kind: 'duplicate' };
  if (!http.httpOk || !result?.status) {
    return { kind: 'retryable', reason: `http-${http.httpStatus}` };
  }
  if (isAcceptedStatus(result.status)) {
    return {
      kind: 'accepted',
      status: result.status,
      ...(result.code ? { code: result.code } : {}),
      ...(result.delivery ? { delivery: result.delivery } : {}),
      ...(result.pingedAt ? { pingedAt: result.pingedAt } : {}),
    };
  }
  return { kind: 'retryable', reason: result.status };
}

export function settleCaptureAttempt(
  retry: HandoffRetryState,
  http: SummerHttpResult,
  at: Date
): CaptureSettlement {
  const answer = classifySummerAnswer(http);
  if (answer.kind === 'accepted') {
    return {
      retry: {
        ...retry,
        acceptedStatus: answer.status,
        acceptedAt: at.toISOString(),
        claim: null,
      },
      accepted: true,
      acceptedStatus: answer.status,
      ...(answer.pingedAt ? { pingedAt: answer.pingedAt } : {}),
      ...(answer.code ? { code: answer.code } : {}),
      ...(answer.delivery ? { delivery: answer.delivery } : {}),
      at,
    };
  }
  if (answer.kind === 'duplicate') {
    return {
      retry: { ...retry, stopReason: 'duplicate', claim: null },
      accepted: false,
      at,
    };
  }
  return {
    retry: { ...retry, claim: null },
    accepted: false,
    error: `summer-customer-voice-${answer.reason}`,
    at,
  };
}

/** Known-good statuses only. An unknown 200 must not look accepted. */
export function summerAcceptedStage(
  settled: Pick<CaptureSettlement, 'accepted'>
): 'summer_accepted' | undefined {
  return settled.accepted ? 'summer_accepted' : undefined;
}

export function decideHandoffAction(input: {
  readonly now: Date;
  readonly remainingMs: number;
  readonly candidate: HandoffCandidate;
}): HandoffDecision {
  const voice = input.candidate.customerVoice;
  if (!voice.handoffEligible) return { kind: 'skip', reason: 'not-eligible' };
  if (voice.test) return { kind: 'skip', reason: 'test' };
  const retry = voice.retry;
  if (!retry)
    return missingAttemptDecision(
      input.candidate,
      input.now,
      input.remainingMs
    );
  if (retry.acceptedStatus) return { kind: 'skip', reason: 'accepted' };
  if (retry.alert.sentAt) return { kind: 'skip', reason: 'alert-sent' };
  if (claimIsFresh(retry.claim, input.now))
    return { kind: 'skip', reason: 'claimed' };
  const desired = desiredAction(retry, input.now);
  if (desired.kind === 'resend' && input.remainingMs < SUMMER_CALL_BUDGET_MS) {
    return { kind: 'skip', reason: 'budget' };
  }
  if (desired.kind === 'alert' && input.remainingMs < ALERT_CALL_BUDGET_MS) {
    return { kind: 'skip', reason: 'budget' };
  }
  return desired;
}

export function buildUnconfirmedDeliveryAlert(input: {
  readonly id: string;
  readonly channel: string;
  readonly at: string;
  readonly urgent: boolean;
}): UnconfirmedAlertEmail {
  const urgency = input.urgent ? 'urgent' : 'normal';
  const text = [
    'Delivery is unconfirmed.',
    `Record: ${input.id}.`,
    `Channel: ${input.channel}.`,
    `Time: ${input.at}.`,
    `Urgency: ${urgency}.`,
  ].join(' ');
  const html = `<p>${escapeHtml(text)}</p>`;
  return {
    subject: 'Customer message delivery unconfirmed',
    text,
    html,
    idempotencyKey: `customer-voice-unconfirmed:${input.id}`,
  };
}

export function assertAlertDoesNotLeak(
  email: UnconfirmedAlertEmail,
  secrets: { readonly message?: string; readonly replyTo?: string | null }
): void {
  const blob = `${email.subject}\n${email.text}\n${email.html}\n${email.idempotencyKey}`;
  for (const secret of [secrets.message, secrets.replyTo]) {
    if (secret && secret.length >= 4 && blob.includes(secret)) {
      throw new Error('unconfirmed-alert-leaked-private-field');
    }
  }
  if (!email.text.includes('unconfirmed')) {
    throw new Error('unconfirmed-alert-missing-status');
  }
  if (/\bfailed\b/iu.test(email.text) || /\bfailed\b/iu.test(email.subject)) {
    throw new Error('unconfirmed-alert-says-failed');
  }
}

export function readHandoffRetry(value: unknown): HandoffRetryState | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.firstAttemptAt !== 'string' ||
    typeof value.pacificDay !== 'string' ||
    typeof value.lastAttemptAt !== 'string' ||
    typeof value.requestBody !== 'string' ||
    typeof value.attempts !== 'number' ||
    !Number.isInteger(value.attempts) ||
    value.attempts < 1
  ) {
    return null;
  }
  const acceptedStatus = isAcceptedStatus(value.acceptedStatus)
    ? value.acceptedStatus
    : undefined;
  const stopReason = isStopReason(value.stopReason)
    ? value.stopReason
    : undefined;
  const alert = isRecord(value.alert) ? value.alert : {};
  const alertAttempts =
    typeof alert.attempts === 'number' && alert.attempts >= 0
      ? alert.attempts
      : 0;
  return {
    firstAttemptAt: value.firstAttemptAt,
    pacificDay: value.pacificDay,
    attempts: value.attempts,
    lastAttemptAt: value.lastAttemptAt,
    requestBody: value.requestBody,
    ...(acceptedStatus ? { acceptedStatus } : {}),
    ...(typeof value.acceptedAt === 'string'
      ? { acceptedAt: value.acceptedAt }
      : {}),
    ...(stopReason ? { stopReason } : {}),
    claim: readClaim(value.claim),
    alert: {
      attempts: alertAttempts,
      ...(typeof alert.sentAt === 'string' ? { sentAt: alert.sentAt } : {}),
      ...(typeof alert.lastError === 'string'
        ? { lastError: alert.lastError }
        : {}),
    },
  };
}

export async function runCustomerVoiceHandoffRetry(
  deps: HandoffRetryDeps
): Promise<HandoffRunReceipt> {
  if (!deps.isProduction) {
    return {
      action: 'skipped',
      reason: 'not-production',
      summerCalls: 0,
      alertCalls: 0,
    };
  }
  const candidates = await deps.listCandidates();
  const due = candidates
    .map(candidate => ({
      candidate,
      decision: decideHandoffAction({
        now: deps.now,
        remainingMs: deps.remainingMs,
        candidate,
      }),
    }))
    .filter(
      (
        item
      ): item is {
        candidate: HandoffCandidate;
        decision: Exclude<HandoffDecision, { kind: 'skip' }>;
      } => item.decision.kind !== 'skip'
    )
    .sort((left, right) =>
      (
        left.candidate.customerVoice.retry?.lastAttemptAt ??
        left.candidate.capturedAt
      ).localeCompare(
        right.candidate.customerVoice.retry?.lastAttemptAt ??
          right.candidate.capturedAt
      )
    );
  const picked = due[0];
  if (!picked) {
    const blocked = candidates.some(candidate => {
      const decision = decideHandoffAction({
        now: deps.now,
        remainingMs: SUMMER_CALL_BUDGET_MS,
        candidate,
      });
      return decision.kind === 'resend' || decision.kind === 'alert';
    });
    return {
      action: 'skipped',
      reason: blocked ? 'budget' : 'none-due',
      summerCalls: 0,
      alertCalls: 0,
    };
  }

  const claim: HandoffClaim = {
    token: deps.newToken(),
    purpose: picked.decision.kind,
    claimedAt: deps.now.toISOString(),
  };
  const claimed = await deps.claim(picked.candidate.id, claim);
  if (!claimed) {
    return {
      action: 'skipped',
      reason: 'claim-lost',
      id: picked.candidate.id,
      summerCalls: 0,
      alertCalls: 0,
    };
  }

  if (picked.decision.kind === 'resend') {
    return resendClaimed(deps, picked.candidate, claim);
  }
  return alertClaimed(deps, picked.candidate, claim, picked.decision.reason);
}

function missingAttemptDecision(
  candidate: HandoffCandidate,
  now: Date,
  remainingMs: number
): HandoffDecision {
  const captured = Date.parse(candidate.capturedAt);
  if (Number.isNaN(captured)) return { kind: 'skip', reason: 'malformed' };
  if (pacificDay(now) !== pacificDay(new Date(captured))) {
    return budgetedAlert('missing-body', remainingMs);
  }
  if (now.getTime() - captured < RESEND_AFTER_MS) {
    return { kind: 'skip', reason: 'waiting' };
  }
  return budgetedAlert('missing-body', remainingMs);
}

function desiredAction(retry: HandoffRetryState, now: Date): HandoffDecision {
  if (retry.stopReason) return { kind: 'alert', reason: retry.stopReason };
  if (!retry.requestBody) return { kind: 'alert', reason: 'missing-body' };
  if (pacificDay(now) !== retry.pacificDay) {
    return { kind: 'alert', reason: 'pacific_day' };
  }
  if (retry.attempts >= MAX_SUMMER_ATTEMPTS) {
    return { kind: 'alert', reason: 'exhausted' };
  }
  const last = Date.parse(retry.lastAttemptAt);
  if (Number.isNaN(last) || now.getTime() - last < RESEND_AFTER_MS) {
    return { kind: 'skip', reason: 'waiting' };
  }
  return { kind: 'resend' };
}

function budgetedAlert(
  reason: HandoffStopReason,
  remainingMs: number
): HandoffDecision {
  if (remainingMs < ALERT_CALL_BUDGET_MS)
    return { kind: 'skip', reason: 'budget' };
  return { kind: 'alert', reason };
}

async function resendClaimed(
  deps: HandoffRetryDeps,
  candidate: HandoffCandidate,
  claim: HandoffClaim
): Promise<HandoffRunReceipt> {
  const retry = candidate.customerVoice.retry;
  if (!retry?.requestBody) {
    return alertClaimed(deps, candidate, claim, 'missing-body');
  }
  const started: HandoffRetryState = {
    ...retry,
    attempts: retry.attempts + 1,
    lastAttemptAt: deps.now.toISOString(),
    claim,
  };
  if (!(await deps.commit(candidate.id, claim.token, started))) {
    return {
      action: 'skipped',
      reason: 'claim-lost',
      id: candidate.id,
      summerCalls: 0,
      alertCalls: 0,
    };
  }
  let http: SummerHttpResult;
  try {
    http = await deps.sendToSummer(started.requestBody);
  } catch {
    http = { httpOk: false, httpStatus: 0, result: null };
  }
  const answer = classifySummerAnswer(http);
  if (answer.kind === 'accepted') {
    const accepted: HandoffRetryState = {
      ...started,
      acceptedStatus: answer.status,
      acceptedAt: deps.now.toISOString(),
      claim: null,
    };
    await deps.commit(candidate.id, claim.token, accepted);
    return {
      action: 'accepted',
      reason: answer.status,
      id: candidate.id,
      summerCalls: 1,
      alertCalls: 0,
    };
  }
  if (answer.kind === 'duplicate') {
    return alertClaimed(
      deps,
      candidate,
      claim,
      'duplicate',
      { ...started, stopReason: 'duplicate' },
      1
    );
  }
  const exhausted = started.attempts >= MAX_SUMMER_ATTEMPTS;
  if (exhausted) {
    return alertClaimed(
      deps,
      candidate,
      claim,
      'exhausted',
      { ...started, stopReason: 'exhausted' },
      1
    );
  }
  await deps.commit(candidate.id, claim.token, { ...started, claim: null });
  return {
    action: 'resent',
    reason: answer.reason,
    id: candidate.id,
    summerCalls: 1,
    alertCalls: 0,
  };
}

async function alertClaimed(
  deps: HandoffRetryDeps,
  candidate: HandoffCandidate,
  claim: HandoffClaim,
  reason: HandoffStopReason,
  retry = retryForAlert(candidate, claim, reason, deps.now),
  summerCalls = 0
): Promise<HandoffRunReceipt> {
  const stopped: HandoffRetryState = { ...retry, stopReason: reason, claim };
  if (!(await deps.commit(candidate.id, claim.token, stopped))) {
    return {
      action: 'skipped',
      reason: 'claim-lost',
      id: candidate.id,
      summerCalls,
      alertCalls: 0,
    };
  }
  const email = buildUnconfirmedDeliveryAlert({
    id: candidate.id,
    channel: candidate.customerVoice.channel,
    at: stopped.firstAttemptAt,
    urgent: candidate.customerVoice.urgent,
  });
  try {
    assertAlertDoesNotLeak(email, {
      message: candidate.message,
      replyTo: candidate.replyTo,
    });
  } catch {
    await deps.commit(candidate.id, claim.token, {
      ...stopped,
      claim: null,
      alert: {
        attempts: stopped.alert.attempts + 1,
        lastError: 'unconfirmed-alert-leaked-private-field',
      },
    });
    return {
      action: 'alert-failed',
      reason: 'leaked',
      id: candidate.id,
      summerCalls,
      alertCalls: 0,
    };
  }
  let result: UnconfirmedAlertResult;
  try {
    result = await deps.sendAlert(email);
  } catch {
    result = { success: false, error: 'alert-sender-threw' };
  }
  const sent = result.success === true;
  const next: HandoffRetryState = {
    ...stopped,
    claim: null,
    alert: sent
      ? { attempts: stopped.alert.attempts, sentAt: deps.now.toISOString() }
      : {
          attempts: stopped.alert.attempts + 1,
          ...(result.error ? { lastError: result.error } : {}),
        },
  };
  await deps.commit(candidate.id, claim.token, next);
  return {
    action: sent ? 'alerted' : 'alert-failed',
    reason,
    id: candidate.id,
    summerCalls,
    alertCalls: 1,
  };
}

function retryForAlert(
  candidate: HandoffCandidate,
  claim: HandoffClaim,
  reason: HandoffStopReason,
  now: Date
): HandoffRetryState {
  if (candidate.customerVoice.retry) {
    return { ...candidate.customerVoice.retry, stopReason: reason, claim };
  }
  const captured = candidate.capturedAt || now.toISOString();
  return {
    firstAttemptAt: captured,
    pacificDay: pacificDay(new Date(captured)),
    attempts: 1,
    lastAttemptAt: captured,
    requestBody: '',
    stopReason: reason,
    claim,
    alert: { attempts: 0 },
  };
}

function claimIsFresh(claim: HandoffClaim | null, now: Date): boolean {
  if (!claim) return false;
  const claimedAt = Date.parse(claim.claimedAt);
  if (Number.isNaN(claimedAt)) return false;
  return now.getTime() - claimedAt < CLAIM_LEASE_MS;
}

function isDuplicateSuppression(result: SummerResultBody): boolean {
  if (result.status === 'duplicate') return true;
  return (
    result.status === 'suppressed' &&
    (result.code === 'duplicate' || result.reason === 'duplicate')
  );
}

function isAcceptedStatus(value: unknown): value is SummerAcceptedStatus {
  return value === 'pinged' || value === 'digested' || value === 'replay';
}

function isStopReason(value: unknown): value is HandoffStopReason {
  return (
    value === 'duplicate' ||
    value === 'pacific_day' ||
    value === 'exhausted' ||
    value === 'missing-body'
  );
}

function readClaim(value: unknown): HandoffClaim | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.token !== 'string' ||
    (value.purpose !== 'resend' && value.purpose !== 'alert') ||
    typeof value.claimedAt !== 'string'
  ) {
    return null;
  }
  return {
    token: value.token,
    purpose: value.purpose,
    claimedAt: value.claimedAt,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

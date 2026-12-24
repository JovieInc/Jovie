/**
 * Retry a saved customer-voice handoff Summer has not accepted.
 * Try 1 is the capture. At most three resends, and only when the 45s budget
 * stays inside the Pacific day of the first try. A duplicate, a day we cannot
 * resend inside, a third failure, or a missing body is one Sentry report.
 * No email.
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
  readonly purpose: 'resend' | 'report';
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

/** Metadata only. Never the message, address, request body, or Summer's text. */
export type UnconfirmedReport = {
  readonly id: string;
  readonly channel: string;
  readonly urgent: boolean;
  readonly reason: HandoffStopReason;
  readonly attempts: number;
  readonly firstAttemptAt: string;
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
        | 'reported'
        | 'claimed'
        | 'waiting'
        | 'budget'
        | 'malformed';
    }
  | { readonly kind: 'resend' }
  | { readonly kind: 'report'; readonly reason: HandoffStopReason };

export type HandoffRunReceipt = {
  readonly action:
    | 'skipped'
    | 'resent'
    | 'accepted'
    | 'reported'
    | 'report-failed';
  readonly reason: string;
  readonly id?: string;
  readonly summerCalls: number;
  readonly reportCalls: number;
};

/** Fields the first Summer attempt writes beside retry. A resend copies them. */
export type HandoffAcceptanceRecord = {
  readonly code?: string;
  readonly delivery?: string;
  readonly stages: Partial<
    Record<'summer_accepted' | 'pinged' | 'digested', string>
  >;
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
    retry: HandoffRetryState,
    acceptance?: HandoffAcceptanceRecord
  ) => Promise<boolean>;
  readonly sendToSummer: (body: string) => Promise<SummerHttpResult>;
  readonly reportUnconfirmed: (report: UnconfirmedReport) => Promise<void>;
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
  if (retry.alert.sentAt) return { kind: 'skip', reason: 'reported' };
  if (claimIsFresh(retry.claim, input.now))
    return { kind: 'skip', reason: 'claimed' };
  const desired = desiredAction(retry, input.now);
  if (desired.kind === 'resend' && input.remainingMs < SUMMER_CALL_BUDGET_MS) {
    return { kind: 'skip', reason: 'budget' };
  }
  if (desired.kind === 'report' && input.remainingMs < ALERT_CALL_BUDGET_MS) {
    return { kind: 'skip', reason: 'budget' };
  }
  return desired;
}

export function buildUnconfirmedReport(input: {
  readonly id: string;
  readonly channel: string;
  readonly urgent: boolean;
  readonly reason: HandoffStopReason;
  readonly attempts: number;
  readonly firstAttemptAt: string;
}): UnconfirmedReport {
  return {
    id: input.id,
    channel: input.channel,
    urgent: input.urgent,
    reason: input.reason,
    attempts: input.attempts,
    firstAttemptAt: input.firstAttemptAt,
  };
}

export function assertReportDoesNotLeak(
  report: UnconfirmedReport,
  secrets: {
    readonly message?: string;
    readonly replyTo?: string | null;
    readonly requestBody?: string;
    readonly summerText?: string;
    readonly rawError?: string;
  }
): void {
  const blob = JSON.stringify(report);
  for (const secret of Object.values(secrets)) {
    if (secret && secret.length >= 4 && blob.includes(secret)) {
      throw new Error('unconfirmed-report-leaked-private-field');
    }
  }
  const allowed = [
    'id',
    'channel',
    'urgent',
    'reason',
    'attempts',
    'firstAttemptAt',
  ];
  if (Object.keys(report).some(key => !allowed.includes(key))) {
    throw new Error('unconfirmed-report-leaked-private-field');
  }
}

/** A 45s call started now must still arrive on `day`, Pacific. */
export function resendFitsPacificDay(now: Date, day: string): boolean {
  return pacificDay(new Date(now.getTime() + SUMMER_CALL_BUDGET_MS)) === day;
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
  if (retry.stopReason) return { kind: 'report', reason: retry.stopReason };
  if (!retry.requestBody) return { kind: 'report', reason: 'missing-body' };
  if (pacificDay(now) !== retry.pacificDay) {
    return { kind: 'report', reason: 'pacific_day' };
  }
  if (retry.attempts >= MAX_SUMMER_ATTEMPTS) {
    return { kind: 'report', reason: 'exhausted' };
  }
  if (!resendFitsPacificDay(now, retry.pacificDay)) {
    return { kind: 'report', reason: 'pacific_day' };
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
  return { kind: 'report', reason };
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
    (value.purpose !== 'resend' && value.purpose !== 'report') ||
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

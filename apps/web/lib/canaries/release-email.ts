/** JOV-9779 release-email canary. Fail closed without both synthetic ids. */
import { z } from 'zod';
import { parseSyntheticPrincipalEmail } from '@/lib/synthetic/principals';
import {
  isInternalOrTestAccountEmail,
  normalizeEmail,
} from '@/lib/utils/email';
export const RELEASE_EMAIL_CANARY_NAME = 'release-email' as const;
export const RELEASE_EMAIL_CANARY_ACTOR_ID = 'release' as const;
export const RELEASE_EMAIL_CANARY_SUBSCRIBER_RUN_TAG = 'email' as const;
export const RELEASE_EMAIL_CANARY_ARTIST_RUN_TAG = 'artist' as const;
export const RELEASE_EMAIL_CANARY_REDIS_KEY = 'canary:release-email:latest';
export const RELEASE_EMAIL_CANARY_PENDING_REDIS_KEY =
  'canary:release-email:pending';
export const RELEASE_EMAIL_CANARY_DELIVERY_SLA_MS = 30 * 60_000;
/** The canary runs hourly; anything older than this is a skipped run. */
export const RELEASE_EMAIL_CANARY_MAX_RUN_AGE_MS = 90 * 60_000;
export const RELEASE_EMAIL_CANARY_METADATA_KEY = 'releaseEmailCanaryRunId';
/** Release metadata and delivery-log key holding the one-time marker. */
export const RELEASE_EMAIL_CANARY_MARKER_KEY = 'releaseEmailCanaryMarker';
export const RELEASE_EMAIL_CANARY_BUILD_KEY = 'releaseEmailCanaryBuildSha';
/** Header that carries the one-time marker inside the email itself. */
export const RELEASE_EMAIL_CANARY_MARKER_HEADER = 'X-Jovie-Canary-Marker';
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const RUN_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
const MARKER_PATTERN = /^[0-9a-f]{32}$/;
const COMMIT_SHA_PATTERN = /^[0-9a-f]{40}$/;
export interface ReleaseEmailCanaryScope {
  readonly creatorProfileId: string;
  readonly recipientEmail: string;
}
function isCanaryPrincipal(email: string, runTag: string): boolean {
  const parsed = parseSyntheticPrincipalEmail(email);
  return (
    parsed?.actorId === RELEASE_EMAIL_CANARY_ACTOR_ID &&
    parsed.runTag === runTag &&
    isInternalOrTestAccountEmail(email)
  );
}
export function isReleaseEmailCanarySubscriberEmail(
  email: string | null | undefined
): boolean {
  return (
    !!email && isCanaryPrincipal(email, RELEASE_EMAIL_CANARY_SUBSCRIBER_RUN_TAG)
  );
}
export function isReleaseEmailCanaryArtistEmail(
  email: string | null | undefined
): boolean {
  return (
    !!email && isCanaryPrincipal(email, RELEASE_EMAIL_CANARY_ARTIST_RUN_TAG)
  );
}
export function readReleaseEmailCanaryScope(
  env: Readonly<{
    RELEASE_EMAIL_CANARY_PROFILE_ID?: string | undefined;
    RELEASE_EMAIL_CANARY_INBOX?: string | undefined;
  }>
): ReleaseEmailCanaryScope | null {
  const creatorProfileId = env.RELEASE_EMAIL_CANARY_PROFILE_ID?.trim();
  const inbox = env.RELEASE_EMAIL_CANARY_INBOX?.trim();
  if (!creatorProfileId || !inbox) return null;
  if (!UUID_PATTERN.test(creatorProfileId)) return null;
  if (!isReleaseEmailCanarySubscriberEmail(inbox)) return null;
  return {
    creatorProfileId: creatorProfileId.toLowerCase(),
    recipientEmail: normalizeEmail(inbox),
  };
}
export function isReleaseEmailCanaryRecipient(
  scope: ReleaseEmailCanaryScope | null,
  target: Readonly<{
    creatorProfileId: string;
    channel: string | null | undefined;
    email: string | null | undefined;
  }>
): boolean {
  if (!scope || target.channel !== 'email' || !target.email) return false;
  return (
    target.creatorProfileId.toLowerCase() === scope.creatorProfileId &&
    normalizeEmail(target.email) === scope.recipientEmail &&
    isReleaseEmailCanarySubscriberEmail(target.email)
  );
}
export function buildReleaseEmailCanaryRunId(now: Date): string {
  return `rel-${now
    .toISOString()
    .replaceAll(/[^0-9]/g, '')
    .slice(0, 14)}`;
}
export function buildReleaseEmailCanaryReleaseTitle(runId: string): string {
  if (!RUN_ID_PATTERN.test(runId)) {
    throw new Error(`Release-email canary run id "${runId}" is malformed`);
  }
  return `Release canary ${runId}`;
}
/**
 * What ties one canary send to its receipt: the marker travels inside the
 * email, and the same marker plus the sending build go on the delivery log row
 * that records the provider message id. Null for every other recipient.
 */
export function buildReleaseEmailCanarySendProof(
  scope: ReleaseEmailCanaryScope | null,
  target: Parameters<typeof isReleaseEmailCanaryRecipient>[1],
  marker: string | null | undefined,
  buildSha: string | undefined
): {
  readonly headers: Record<string, string>;
  readonly deliveryMetadata: Record<string, string>;
} | null {
  if (!marker || !MARKER_PATTERN.test(marker)) return null;
  if (!isReleaseEmailCanaryRecipient(scope, target)) return null;
  return {
    headers: { [RELEASE_EMAIL_CANARY_MARKER_HEADER]: marker },
    deliveryMetadata: {
      [RELEASE_EMAIL_CANARY_MARKER_KEY]: marker,
      ...(buildSha && { [RELEASE_EMAIL_CANARY_BUILD_KEY]: buildSha }),
    },
  };
}
export const releaseEmailCanaryPendingRunSchema = z.object({
  schemaVersion: z.literal(2),
  runId: z.string().regex(RUN_ID_PATTERN),
  marker: z.string().regex(MARKER_PATTERN),
  releaseId: z.string().uuid(),
  releaseTitle: z.string().min(1),
  releaseCreatedAt: z.string().datetime(),
  smartLinkUrl: z.string().url(),
  deployedSha: z.string().nullable(),
});
export type ReleaseEmailCanaryPendingRun = z.infer<
  typeof releaseEmailCanaryPendingRunSchema
>;
export const RELEASE_EMAIL_CANARY_FAILURE_REASONS = [
  'not_configured',
  'canary_profile_invalid',
  'run_failed',
  'no_pending_run',
  'run_skipped',
  'not_scheduled',
  'not_sent',
  'no_provider_message_id',
  'duplicate_send',
  'marker_mismatch',
  'wrong_build',
  'delivery_reports_unavailable',
  'inbox_unavailable',
  'bounced',
  'delivery_not_reported',
  'not_delivered',
  'duplicate_delivery',
  'content_mismatch',
  'sla_exceeded',
] as const;
export type ReleaseEmailCanaryFailureReason =
  (typeof RELEASE_EMAIL_CANARY_FAILURE_REASONS)[number];
const isoOrNull = z.string().datetime().nullable();
const msOrNull = z.number().int().nonnegative().nullable();
const stepSchema = z.object({
  result: z.enum(['proven', 'not_proven']),
  at: isoOrNull,
});
export const releaseEmailCanaryReceiptSchema = z.object({
  schemaVersion: z.literal(2),
  canary: z.literal(RELEASE_EMAIL_CANARY_NAME),
  runAt: z.string().datetime(),
  status: z.enum(['passed', 'failed']),
  failureReason: z.enum(RELEASE_EMAIL_CANARY_FAILURE_REASONS).nullable(),
  /** The build serving when the receipt was written. */
  deployedSha: z.string().nullable(),
  /** The build that sent the message. */
  sentBuildSha: z.string().nullable(),
  marker: z.string().nullable(),
  evaluatedRunId: z.string().nullable(),
  releaseId: z.string().nullable(),
  notificationId: z.string().nullable(),
  providerMessageId: z.string().nullable(),
  releaseCreatedAt: isoOrNull,
  scheduledAt: isoOrNull,
  sentAt: isoOrNull,
  inboxReceivedAt: isoOrNull,
  steps: z.object({
    sentByServingBuild: stepSchema,
    acceptedByProvider: stepSchema,
    reportedDelivered: stepSchema,
    readInInbox: stepSchema,
  }),
  latenciesMs: z.object({
    schedule: msOrNull,
    send: msOrNull,
    delivered: msOrNull,
    total: msOrNull,
  }),
  nextRunId: z.string().nullable(),
});
export type ReleaseEmailCanaryReceipt = z.infer<
  typeof releaseEmailCanaryReceiptSchema
>;
export interface ReleaseEmailCanaryObservation {
  readonly runAt: Date;
  readonly deployedSha: string | null;
  readonly pending: ReleaseEmailCanaryPendingRun | null;
  readonly notification: {
    readonly id: string;
    readonly status: string;
    readonly createdAt: Date;
    readonly sentAt: Date | null;
  } | null;
  /** Every logged send of this notification. More than one is a duplicate. */
  readonly sends: ReadonlyArray<{
    readonly providerMessageId: string | null;
    readonly marker: string | null;
    readonly buildSha: string | null;
    readonly acceptedAt: Date;
  }>;
  /** Signed provider reports to this inbox; null when none can arrive. */
  readonly providerReports: ReadonlyArray<{
    readonly providerMessageId: string | null;
    readonly status: 'delivered' | 'bounced' | 'complained';
    readonly reportedAt: Date;
  }> | null;
  readonly inboxMessages: ReadonlyArray<{
    readonly receivedAt: Date;
    readonly headers: Readonly<Record<string, string>> | null;
    readonly bodyHtml: string | null;
  }> | null;
  readonly nextRunId: string | null;
}
function diffMs(from: Date | null, to: Date | null): number | null {
  if (!from || !to) return null;
  return Math.max(0, to.getTime() - from.getTime());
}
const NOT_PROVEN = { result: 'not_proven' as const, at: null };
const EMPTY_RECEIPT = {
  schemaVersion: 2 as const,
  canary: RELEASE_EMAIL_CANARY_NAME,
  status: 'failed' as const,
  failureReason: null,
  deployedSha: null,
  sentBuildSha: null,
  marker: null,
  evaluatedRunId: null,
  releaseId: null,
  notificationId: null,
  providerMessageId: null,
  releaseCreatedAt: null,
  scheduledAt: null,
  sentAt: null,
  inboxReceivedAt: null,
  steps: {
    sentByServingBuild: NOT_PROVEN,
    acceptedByProvider: NOT_PROVEN,
    reportedDelivered: NOT_PROVEN,
    readInInbox: NOT_PROVEN,
  },
  latenciesMs: { schedule: null, send: null, delivered: null, total: null },
  nextRunId: null,
};
function finishReceipt(
  fields: Partial<ReleaseEmailCanaryReceipt> &
    Pick<ReleaseEmailCanaryReceipt, 'runAt'>
): ReleaseEmailCanaryReceipt {
  return releaseEmailCanaryReceiptSchema.parse({ ...EMPTY_RECEIPT, ...fields });
}
function readMarkerHeader(
  headers: Readonly<Record<string, string>> | null
): string | null {
  const wanted = RELEASE_EMAIL_CANARY_MARKER_HEADER.toLowerCase();
  const entry = Object.entries(headers ?? {}).find(
    ([name]) => name.toLowerCase() === wanted
  );
  return entry?.[1].trim() ?? null;
}
function onlyOne<T>(items: ReadonlyArray<T>): T | null {
  return items.length === 1 ? (items[0] ?? null) : null;
}
function isWithin(from: Date, to: Date | null, limitMs: number): boolean {
  return (diffMs(from, to) ?? Number.POSITIVE_INFINITY) <= limitMs;
}
/**
 * Passes only when one message was sent by the serving build, accepted by the
 * provider, reported delivered under that provider message id, and read from
 * the canary inbox carrying this run's one-time marker.
 */
export function evaluateReleaseEmailCanary(
  observation: ReleaseEmailCanaryObservation
): ReleaseEmailCanaryReceipt {
  const { pending, notification, sends, providerReports, inboxMessages } =
    observation;
  const releaseCreatedAt = pending ? new Date(pending.releaseCreatedAt) : null;
  const scheduledAt = notification?.createdAt ?? null;
  const sentAt = notification?.sentAt ?? null;
  const send = onlyOne(sends);
  // The gateway adapter reports 'sent' when the provider returned no id.
  const providerMessageId =
    send?.providerMessageId && send.providerMessageId !== 'sent'
      ? send.providerMessageId
      : null;
  const markerSent = !!pending && send?.marker === pending.marker;
  const servingBuildSent =
    COMMIT_SHA_PATTERN.test(observation.deployedSha ?? '') &&
    send?.buildSha === observation.deployedSha;
  const reports = (providerReports ?? []).filter(
    report =>
      providerMessageId !== null &&
      report.providerMessageId === providerMessageId
  );
  const deliveries = reports.filter(report => report.status === 'delivered');
  const delivery = reports.length === 1 ? onlyOne(deliveries) : null;
  const matching = (inboxMessages ?? []).filter(
    message => pending && readMarkerHeader(message.headers) === pending.marker
  );
  const received = onlyOne(matching);
  const inboxReceivedAt = received?.receivedAt ?? null;
  const readable =
    !!pending &&
    !!received?.bodyHtml?.includes(pending.smartLinkUrl) &&
    /unsubscribe/i.test(received.bodyHtml);

  const findFailure = (): ReleaseEmailCanaryFailureReason | null => {
    if (!pending || !releaseCreatedAt) return 'no_pending_run';
    if (
      !isWithin(
        releaseCreatedAt,
        observation.runAt,
        RELEASE_EMAIL_CANARY_MAX_RUN_AGE_MS
      )
    )
      return 'run_skipped';
    if (!notification) return 'not_scheduled';
    if (notification.status !== 'sent' || !sentAt) return 'not_sent';
    if (sends.length > 1) return 'duplicate_send';
    if (!providerMessageId) return 'no_provider_message_id';
    if (!markerSent) return 'marker_mismatch';
    if (!servingBuildSent) return 'wrong_build';
    if (inboxMessages === null) return 'inbox_unavailable';
    if (providerReports === null) return 'delivery_reports_unavailable';
    if (reports.some(report => report.status !== 'delivered')) return 'bounced';
    if (deliveries.length === 0) return 'delivery_not_reported';
    if (deliveries.length > 1 || matching.length > 1)
      return 'duplicate_delivery';
    if (matching.length === 0)
      return inboxMessages.length > 0 ? 'marker_mismatch' : 'not_delivered';
    if (!readable) return 'content_mismatch';
    return [delivery?.reportedAt ?? null, inboxReceivedAt].every(at =>
      isWithin(releaseCreatedAt, at, RELEASE_EMAIL_CANARY_DELIVERY_SLA_MS)
    )
      ? null
      : 'sla_exceeded';
  };
  const failureReason = findFailure();
  const step = (proven: boolean, at: Date | null | undefined) => ({
    result: proven ? ('proven' as const) : ('not_proven' as const),
    at: at?.toISOString() ?? null,
  });
  return finishReceipt({
    runAt: observation.runAt.toISOString(),
    status: failureReason ? 'failed' : 'passed',
    failureReason,
    deployedSha: observation.deployedSha,
    sentBuildSha: send?.buildSha ?? null,
    marker: pending?.marker ?? null,
    evaluatedRunId: pending?.runId ?? null,
    releaseId: pending?.releaseId ?? null,
    notificationId: notification?.id ?? null,
    providerMessageId,
    releaseCreatedAt: releaseCreatedAt?.toISOString() ?? null,
    scheduledAt: scheduledAt?.toISOString() ?? null,
    sentAt: sentAt?.toISOString() ?? null,
    inboxReceivedAt: inboxReceivedAt?.toISOString() ?? null,
    steps: {
      sentByServingBuild: step(markerSent && servingBuildSent, sentAt),
      acceptedByProvider: step(
        markerSent && providerMessageId !== null,
        send?.acceptedAt
      ),
      reportedDelivered: step(
        markerSent && delivery !== null,
        delivery?.reportedAt
      ),
      readInInbox: step(readable, inboxReceivedAt),
    },
    latenciesMs: {
      schedule: diffMs(releaseCreatedAt, scheduledAt),
      send: diffMs(scheduledAt, sentAt),
      delivered: diffMs(sentAt, inboxReceivedAt),
      total: diffMs(releaseCreatedAt, inboxReceivedAt),
    },
    nextRunId: observation.nextRunId,
  });
}
/** A stored pass counts only while it is fresh and its build still serves. */
export function isReleaseEmailCanaryProven(
  receipt: ReleaseEmailCanaryReceipt | null,
  now: Date,
  servingSha: string | null
): boolean {
  if (receipt?.status !== 'passed') return false;
  const ageMs = now.getTime() - Date.parse(receipt.runAt);
  return (
    ageMs >= 0 &&
    ageMs <= RELEASE_EMAIL_CANARY_MAX_RUN_AGE_MS &&
    servingSha !== null &&
    receipt.deployedSha === servingSha &&
    receipt.sentBuildSha === servingSha
  );
}
export function buildReleaseEmailCanaryRefusal(
  runAt: Date,
  deployedSha: string | null,
  failureReason: 'not_configured' | 'canary_profile_invalid' | 'run_failed'
): ReleaseEmailCanaryReceipt {
  return finishReceipt({
    runAt: runAt.toISOString(),
    status: 'failed',
    failureReason,
    deployedSha,
  });
}

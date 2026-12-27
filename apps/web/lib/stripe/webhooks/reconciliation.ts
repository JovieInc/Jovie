// Persist unapplied paid events before returning 2xx; failed capture must return
// 5xx for Stripe retry. Unprocessed rows reuse billing replay and audit dedupe.
import { and, sql as drizzleSql, eq, isNull } from 'drizzle-orm';
import { stripeWebhookEvents } from '@/lib/db/schema/billing';
import { captureCriticalError } from '@/lib/error-tracking';
import { withSystemIngestionSession } from '@/lib/ingestion/session';
import { logger } from '@/lib/utils/logger';
import { stripeLedgerKey } from './event-ledger';

export const NEEDS_RECONCILIATION = 'needs_reconciliation' as const;
export const RECONCILED = 'reconciled' as const;

export type StripeReconciliationReason =
  | 'unknown_price_id'
  | 'merch_order_not_found'
  | 'tip_unattributed'
  | 'invoice_unattributed'
  | 'owner_not_found'
  | 'subscription_not_found';

export type StripeReconciliationContext = Readonly<
  Record<string, string | number | boolean | null | readonly string[]>
>;

export class StripeReconciliationRequiredError extends Error {
  readonly reason: StripeReconciliationReason;
  readonly context: StripeReconciliationContext;

  constructor(
    reason: StripeReconciliationReason,
    message: string,
    context: StripeReconciliationContext
  ) {
    super(message);
    this.name = 'StripeReconciliationRequiredError';
    this.reason = reason;
    this.context = context;
  }
}

export function isStripeReconciliationRequiredError(
  error: unknown
): error is StripeReconciliationRequiredError {
  return error instanceof StripeReconciliationRequiredError;
}

// Alert with identifiers only; customer details stay in the database.
function alertContext(
  error: StripeReconciliationRequiredError,
  stripeEventId: string,
  eventType: string,
  route: string,
  webhookRecordId: string
): Record<string, unknown> {
  const priceIds = error.context.priceIds;
  return {
    route,
    stripeEventId,
    eventType,
    webhookRecordId,
    reconciliationReason: error.reason,
    ...(priceIds ? { priceIds } : {}),
  };
}

export interface MarkNeedsReconciliationInput {
  readonly previousReason?: string | null;
  readonly webhookRecordId: string;
  readonly stripeEventId: string;
  readonly eventType: string;
  readonly route: string;
  readonly error: StripeReconciliationRequiredError;
  // Compare the owned lease; keepLease lets blocked replay rows rotate.
  readonly leaseStartedAt?: Date | null;
  readonly keepLease?: boolean;
  readonly now?: Date;
}

// Capture must succeed before alerting or acknowledging the event.
export async function markStripeEventNeedsReconciliation(
  input: MarkNeedsReconciliationInput
): Promise<void> {
  const now = input.now ?? new Date();
  const context = {
    ...input.error.context,
    stripeEventId: input.stripeEventId,
    eventType: input.eventType,
    route: input.route,
  };

  const leaseCondition = input.leaseStartedAt
    ? eq(stripeWebhookEvents.processingStartedAt, input.leaseStartedAt)
    : undefined;

  const [marked] = await withSystemIngestionSession(tx =>
    tx
      .update(stripeWebhookEvents)
      .set({
        reconciliationStatus: NEEDS_RECONCILIATION,
        reconciliationReason: input.error.reason,
        reconciliationContext: context,
        reconciliationFlaggedAt: now,
        reconciledAt: null,
        ...(input.keepLease ? {} : { processingStartedAt: null }),
      })
      .where(
        and(
          eq(stripeWebhookEvents.id, input.webhookRecordId),
          isNull(stripeWebhookEvents.processedAt),
          leaseCondition
        )
      )
      .returning({ id: stripeWebhookEvents.id })
  );

  if (!marked) {
    throw new Error(
      `Stripe event ${input.stripeEventId} could not be marked for reconciliation`
    );
  }

  // Lease acquisition reads the prior marker atomically, including on replay.
  if (
    input.error.reason === 'owner_not_found' &&
    input.previousReason === input.error.reason
  )
    return;

  await captureCriticalError(
    'Stripe event needs reconciliation',
    input.error,
    alertContext(
      input.error,
      input.stripeEventId,
      input.eventType,
      input.route,
      input.webhookRecordId
    )
  );
}

// Successful replay reconciles only previously flagged rows.
export const reconciledStatusOnSuccess = drizzleSql`CASE WHEN ${stripeWebhookEvents.reconciliationStatus} = ${NEEDS_RECONCILIATION} THEN ${RECONCILED} ELSE ${stripeWebhookEvents.reconciliationStatus} END`;

export const reconciledAtOnSuccess = (now: Date) =>
  drizzleSql`CASE WHEN ${stripeWebhookEvents.reconciliationStatus} = ${NEEDS_RECONCILIATION} THEN ${drizzleSql.param(now, stripeWebhookEvents.reconciledAt)} ELSE ${stripeWebhookEvents.reconciledAt} END`;

export interface CaptureStripeEventForReconciliationInput {
  readonly event: {
    readonly id: string;
    readonly type: string;
    readonly created: number;
    readonly data: { readonly object: unknown };
  };
  readonly route: string;
  readonly error: StripeReconciliationRequiredError;
  readonly now?: Date;
}

// Tips are terminal reconciliation rows: processed_at excludes them from
// subscription replay. Failed capture throws so Stripe retries.
export async function captureStripeEventForReconciliation(
  input: CaptureStripeEventForReconciliationInput
): Promise<void> {
  const now = input.now ?? new Date();
  const context = {
    ...input.error.context,
    stripeEventId: input.event.id,
    eventType: input.event.type,
    route: input.route,
  };
  const object = input.event.data.object as { readonly id?: unknown };
  const reconciliation = {
    reconciliationStatus: NEEDS_RECONCILIATION,
    reconciliationReason: input.error.reason,
    reconciliationContext: context,
    reconciliationFlaggedAt: now,
    reconciledAt: null,
    processedAt: now,
    processedBy: 'tips' as const,
    processingStartedAt: null,
  };
  const ledgerKey = stripeLedgerKey('tips', input.event.id);

  const [captured] = await withSystemIngestionSession(tx =>
    tx
      .insert(stripeWebhookEvents)
      .values({
        stripeEventId: ledgerKey,
        type: input.event.type,
        stripeObjectId: typeof object.id === 'string' ? object.id : null,
        stripeCreatedAt: new Date(input.event.created * 1000),
        payload: input.event as unknown as Record<string, unknown>,
        ...reconciliation,
      })
      .onConflictDoUpdate({
        target: stripeWebhookEvents.stripeEventId,
        set: reconciliation,
        // A redelivery after a human reconciled the event must not re-open it.
        setWhere: drizzleSql`${stripeWebhookEvents.reconciliationStatus} IS DISTINCT FROM ${RECONCILED}`,
      })
      .returning({ id: stripeWebhookEvents.id })
  );

  if (!captured) {
    const [existing] = await withSystemIngestionSession(tx =>
      tx
        .select({ status: stripeWebhookEvents.reconciliationStatus })
        .from(stripeWebhookEvents)
        .where(eq(stripeWebhookEvents.stripeEventId, ledgerKey))
        .limit(1)
    );
    if (existing?.status === RECONCILED) return;
    throw new Error(
      `Stripe event ${input.event.id} could not be captured for reconciliation`
    );
  }

  await captureCriticalError(
    'Stripe event needs reconciliation',
    input.error,
    alertContext(
      input.error,
      input.event.id,
      input.event.type,
      input.route,
      captured.id
    )
  );
}

/**
 * Reasons meaning the event names a user or Stripe object this deployment
 * cannot resolve. Retrying never changes that, so a pending row would be
 * stuck forever (JOV-14727).
 */
const UNRESOLVABLE_OWNER_REASONS: ReadonlySet<StripeReconciliationReason> =
  new Set([
    'owner_not_found',
    'invoice_unattributed',
    'subscription_not_found',
  ]);

export const TEST_MODE_ORPHAN = 'test_mode_orphan' as const;

const SETTLED_LIVE_ORPHAN = 'settled_live_orphan' as const;
type OrphanDisposition = typeof TEST_MODE_ORPHAN | typeof SETTLED_LIVE_ORPHAN;

// Only the reversal handler can establish that no money or subscription is open.
// Unknown modes and unidentified live owners always require reconciliation.
export function orphanDisposition(
  event: { readonly livemode?: unknown; readonly type: string },
  error: StripeReconciliationRequiredError
): OrphanDisposition | null {
  if (
    event.livemode === false &&
    UNRESOLVABLE_OWNER_REASONS.has(error.reason)
  ) {
    return TEST_MODE_ORPHAN;
  }
  if (
    event.livemode === true &&
    event.type === 'charge.refunded' &&
    error.reason === 'owner_not_found' &&
    error.context.userId &&
    error.context.refundSettled === true
  ) {
    return SETTLED_LIVE_ORPHAN;
  }
  return null;
}

/** Owner lookup came back empty: flag the event rather than retry forever. */
export function ownerNotFoundError(
  message: string,
  context: StripeReconciliationContext
): StripeReconciliationRequiredError {
  return new StripeReconciliationRequiredError(
    'owner_not_found',
    message,
    context
  );
}

/** Stripe answered resource_missing: the object is gone, so retry cannot help. */
export function isStripeResourceMissing(error: unknown): boolean {
  return (
    error !== null &&
    typeof error === 'object' &&
    (error as { code?: unknown }).code === 'resource_missing'
  );
}

interface MarkSettledOrphanInput {
  readonly disposition: OrphanDisposition;
  readonly webhookRecordId: string;
  readonly stripeEventId: string;
  readonly eventType: string;
  readonly route: string;
  readonly error: StripeReconciliationRequiredError;
  readonly leaseStartedAt: Date;
  readonly now?: Date;
}

/**
 * Close a settled orphan as processed under the caller's lease. Billing
 * state is untouched; the reason and context record why. A row flagged
 * earlier is closed as reconciled. A failed write throws so the caller
 * keeps the row retryable.
 */
export async function markStripeEventSettledOrphan(
  input: MarkSettledOrphanInput
): Promise<void> {
  const now = input.now ?? new Date();
  const [marked] = await withSystemIngestionSession(tx =>
    tx
      .update(stripeWebhookEvents)
      .set({
        processedAt: now,
        processedBy: 'billing',
        processingStartedAt: null,
        reconciliationStatus: reconciledStatusOnSuccess,
        reconciledAt: reconciledAtOnSuccess(now),
        reconciliationReason: input.disposition,
        reconciliationContext: {
          ...input.error.context,
          disposition: input.disposition,
          cause: input.error.reason,
          livemode: input.disposition === SETTLED_LIVE_ORPHAN,
          stripeEventId: input.stripeEventId,
          eventType: input.eventType,
          route: input.route,
        },
        reconciliationFlaggedAt: now,
      })
      .where(
        and(
          eq(stripeWebhookEvents.id, input.webhookRecordId),
          isNull(stripeWebhookEvents.processedAt),
          eq(stripeWebhookEvents.processingStartedAt, input.leaseStartedAt)
        )
      )
      .returning({ id: stripeWebhookEvents.id })
  );

  if (!marked) {
    throw new Error(
      `Stripe event ${input.stripeEventId} could not be closed as ${input.disposition}`
    );
  }

  logger.info('[stripe-webhook] Settled event for missing owner', {
    disposition: input.disposition,
    stripeEventId: input.stripeEventId,
    eventType: input.eventType,
    cause: input.error.reason,
    route: input.route,
  });
}

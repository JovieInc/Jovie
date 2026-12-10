import { z } from 'zod';

const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const alias = z.string().regex(/^[a-z0-9-]{1,64}$/);
const utc = z.string().datetime();
const window = z.object({ start: utc, end: utc });
const freshness = z.object({ readAt: utc, freshUntil: utc });
const identity = z.object({
  provider: alias,
  account: alias,
  invoice: alias,
  revision: count,
});
const amount = z.object({
  cents: count,
  currency: z.string().regex(/^[A-Z]{3}$/),
});
const snapshot = z.object({
  schema: z.literal('jovie.provider-delivery/v1'),
  source: identity.extend({
    kind: z.literal('finalized-vendor-invoice'),
    window,
    environment: z.enum(['production', 'preview', 'mixed', 'unknown']),
    freshness,
    billed: amount.extend({ currency: z.literal('USD') }),
    appliedCreditCents: count.nullable(),
    completeProductionCost: z.boolean(),
  }),
  receipts: z
    .array(
      identity.extend({
        kind: z.enum(['payment-failed', 'paid-receipt']),
        amount,
      })
    )
    .max(32),
  settlement: z
    .object({
      kind: z.literal('independent-cash-ledger'),
      freshness,
      transactions: z
        .array(
          identity.extend({
            transaction: alias,
            kind: z.enum(['payment', 'refund']),
            amount,
          })
        )
        .max(32),
    })
    .nullish()
    .catch(null),
  activity: z
    .object({
      window,
      freshness,
      environment: z.literal('production'),
      eligibleActiveWorkspaces: count.nullable(),
      successfulAgentOutcomes: count.nullable(),
    })
    .nullish()
    .catch(null),
});

function matchesInvoice(
  a: z.infer<typeof identity>,
  b: z.infer<typeof identity>
) {
  return (
    a.provider === b.provider &&
    a.account === b.account &&
    a.invoice === b.invoice
  );
}

function sameAmount(a: z.infer<typeof amount>, b: z.infer<typeof amount>) {
  return a.currency === b.currency && a.cents === b.cents;
}

function isFresh(read: z.infer<typeof freshness>, after: number, now: number) {
  const readAt = Date.parse(read.readAt);
  return after <= readAt && readAt <= now && now <= Date.parse(read.freshUntil);
}

function perUnit(cents: number | null, units: number | null | undefined) {
  return cents !== null && units ? cents / units : null;
}

export function reconcileProviderDelivery(value: unknown, now: Date) {
  const parsed = snapshot.safeParse(value);
  if (!parsed.success) return null;

  const { source, receipts, settlement, activity } = parsed.data;
  if (source.provider !== 'neon' || source.account !== 'jovie') return null;
  const start = Date.parse(source.window.start);
  const end = Date.parse(source.window.end);
  if (start >= end) return null;

  const nowMs = now.getTime();
  const paidReceipts = receipts.filter(
    row =>
      matchesInvoice(row, source) &&
      row.revision >= source.revision &&
      row.kind === 'paid-receipt'
  );
  const invoiceState: 'stale' | 'conflict' | 'source-confirmed' = !isFresh(
    source.freshness,
    end,
    nowMs
  )
    ? 'stale'
    : paidReceipts.some(
          row =>
            row.revision !== source.revision ||
            !sameAmount(row.amount, source.billed)
        )
      ? 'conflict'
      : 'source-confirmed';
  const billedCents =
    invoiceState === 'source-confirmed' ? source.billed.cents : null;

  let cashPaidCents: number | null = null;
  if (
    billedCents !== null &&
    settlement &&
    isFresh(settlement.freshness, end, nowMs)
  ) {
    const matched = settlement.transactions.filter(row =>
      matchesInvoice(row, source)
    );
    const first = matched[0];
    if (
      first &&
      matched.every(
        row =>
          row.transaction === first.transaction &&
          row.revision === source.revision &&
          row.kind === 'payment' &&
          sameAmount(row.amount, source.billed)
      )
    ) {
      cashPaidCents = first.amount.cents;
    }
  }

  const matchedActivity =
    activity &&
    activity.environment === source.environment &&
    Date.parse(activity.window.start) === start &&
    Date.parse(activity.window.end) === end &&
    isFresh(activity.freshness, end, nowMs)
      ? activity
      : null;
  const eligibleActiveWorkspaces =
    matchedActivity?.eligibleActiveWorkspaces ?? null;
  const successfulAgentOutcomes =
    matchedActivity?.successfulAgentOutcomes ?? null;
  const deliveryCents = source.completeProductionCost ? billedCents : null;

  return {
    invoiceState,
    environment: source.environment,
    window: source.window,
    readAt: source.freshness.readAt,
    billedCents,
    appliedCreditCents: billedCents === null ? null : source.appliedCreditCents,
    cashPaidCents,
    eligibleActiveWorkspaces,
    successfulAgentOutcomes,
    centsPerWorkspace: perUnit(deliveryCents, eligibleActiveWorkspaces),
    centsPerOutcome: perUnit(deliveryCents, successfulAgentOutcomes),
  };
}

export type ProviderDelivery = NonNullable<
  ReturnType<typeof reconcileProviderDelivery>
>;

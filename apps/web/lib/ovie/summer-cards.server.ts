import 'server-only';

import { and, desc, sql as drizzleSql, eq, like } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { ovieOperatingKv } from '@/lib/db/schema/ovie';
import {
  checkNativeSummerCardRevision,
  type NativeSummerCardDecision,
  replayNativeSummerDecision,
  supportsNativeSummerDecision,
} from './summer-card-decision-policy';
import { summerCardId, summerCardPayloadDigest } from './summer-card-digest';
import {
  effectiveSummerCardDeadline,
  isFreshSummerBuyerScreenshot,
  SUMMER_CARD_DEFAULT_DECIDER,
  SUMMER_CARD_MAX_FEEDBACK,
  type SummerCard,
  type SummerCardInput,
  summerBuyerScreenshotSchema,
  summerCardDecisionContract,
} from './summer-cards';

/**
 * Cards live in the durable Ovie operating KV (no new table): the key is
 * derived from the idempotency key, so the primary key settles replay races.
 */
const KEY_PREFIX = 'summer-card:';
/** A lost compare-and-set re-reads the card this many times. */
const CARD_WRITE_ATTEMPTS = 3;

const storedCardSchema = z.object({
  id: z.string(),
  idempotencyKey: z.string(),
  payloadDigest: z.string(),
  kind: z.enum(['outbound', 'spend', 'taste', 'decision']),
  product: z.enum(['jov', 'lyb', 'company']),
  title: z.string(),
  body: z.string(),
  recommendation: z.string(),
  defaultIfSilent: z.string().nullable(),
  recipient: z.string().nullable(),
  amountUsd: z.number().nullable(),
  preflightReceiptId: z.string().nullable().default(null),
  evidence: z.array(z.string()),
  facts: z.array(z.string()).default([]),
  buyerScreenshot: summerBuyerScreenshotSchema.optional(),
  status: z.enum(['pending', 'approved', 'rejected']),
  comment: z.string().nullable(),
  decidedBy: z.string().nullable(),
  createdAt: z.string(),
  decidedAt: z.string().nullable(),
  nativeDecisionRevision: z.string().optional(),
  // Deadline contract fields; rows filed before it parse with legacy defaults.
  decideBy: z.string().nullable().default(null),
  defaultDecision: z.enum(['approve', 'reject', 'none']).default('reject'),
  resolution: z.enum(['founder', 'default']).nullable().default(null),
  feedback: z
    .array(z.object({ comment: z.string(), at: z.string() }))
    .default([]),
  feedbackAt: z.string().nullable().default(null),
});

type StoredCard = z.infer<typeof storedCardSchema>;
type StoredCardRow = { readonly card: StoredCard; readonly raw: unknown };

function toCard(stored: StoredCard): SummerCard {
  const {
    payloadDigest: _digest,
    decidedBy: _decidedBy,
    nativeDecisionRevision: _nativeDecisionRevision,
    ...card
  } = stored;
  return {
    ...card,
    decideBy: effectiveSummerCardDeadline(stored),
    // Cards decided before the contract were decided by the founder.
    resolution:
      stored.resolution ?? (stored.status === 'pending' ? null : 'founder'),
  };
}

/** The parsed card plus the raw JSON the compare-and-set must match. */
async function readStoredRow(id: string): Promise<StoredCardRow | null> {
  const [row] = await db
    .select({ value: ovieOperatingKv.value })
    .from(ovieOperatingKv)
    .where(eq(ovieOperatingKv.key, `${KEY_PREFIX}${id}`))
    .limit(1);
  if (!row) return null;
  const parsed = storedCardSchema.safeParse(row.value);
  if (!parsed.success) {
    throw new Error(`Summer card ${id} is not a valid stored card`);
  }
  return { card: parsed.data, raw: row.value };
}

async function readStoredCard(id: string): Promise<StoredCard | null> {
  return (await readStoredRow(id))?.card ?? null;
}

/** Compare-and-set against the exact stored JSON; false when another write won. */
async function replaceStoredCard(
  id: string,
  raw: unknown,
  next: StoredCard,
  now: Date
): Promise<boolean> {
  const updated = await db
    .update(ovieOperatingKv)
    .set({ value: next, updatedAt: now })
    .where(
      and(
        eq(ovieOperatingKv.key, `${KEY_PREFIX}${id}`),
        eq(ovieOperatingKv.value, raw)
      )
    )
    .returning({ key: ovieOperatingKv.key });
  return updated.length === 1;
}

export async function getSummerCard(id: string): Promise<SummerCard | null> {
  const stored = await readStoredCard(id);
  return stored ? toCard(stored) : null;
}

export type SummerCardApprovalEvidence = {
  readonly id: string;
  readonly idempotencyKey: string;
  readonly kind: SummerCard['kind'];
  readonly product: SummerCard['product'];
  readonly body: string;
  readonly recipient: string | null;
  readonly status: SummerCard['status'];
  readonly decidedAt: string | null;
  readonly decideBy: string;
  readonly decidedBy: string | null;
  readonly resolution: SummerCard['resolution'];
};

/**
 * Server-only approval evidence, including the deciding principal omitted from
 * the client-facing card. Callers must still bind every action-specific field.
 */
export async function getSummerCardApprovalEvidence(
  id: string
): Promise<SummerCardApprovalEvidence | null> {
  const stored = await readStoredCard(id);
  if (!stored) return null;
  return {
    id: stored.id,
    idempotencyKey: stored.idempotencyKey,
    kind: stored.kind,
    product: stored.product,
    body: stored.body,
    recipient: stored.recipient,
    status: stored.status,
    decidedAt: stored.decidedAt,
    decideBy: effectiveSummerCardDeadline(stored),
    decidedBy: stored.decidedBy,
    resolution:
      stored.resolution ?? (stored.status === 'pending' ? null : 'founder'),
  };
}

export type SummerCardSubmission =
  | { readonly outcome: 'created'; readonly card: SummerCard }
  | { readonly outcome: 'replayed'; readonly card: SummerCard }
  | { readonly outcome: 'revised'; readonly card: SummerCard }
  | { readonly outcome: 'conflict' };

export interface SummerCardSubmitOptions {
  /** Rewrite a still-pending card whose facts changed; never a decided one. */
  readonly revisePending?: boolean;
}

export async function submitSummerCard(
  input: SummerCardInput,
  now = new Date(),
  options: SummerCardSubmitOptions = {}
): Promise<SummerCardSubmission> {
  const id = summerCardId(input.idempotencyKey);
  const contract = summerCardDecisionContract(input, now);
  const stored: StoredCard = {
    id,
    idempotencyKey: input.idempotencyKey,
    payloadDigest: summerCardPayloadDigest(input),
    kind: input.kind,
    product: input.product,
    title: input.title,
    body: input.body,
    recommendation: input.recommendation,
    defaultIfSilent: contract.policyDefaultIfSilent ?? input.defaultIfSilent,
    recipient: input.recipient,
    amountUsd: input.amountUsd,
    preflightReceiptId: input.preflightReceiptId,
    evidence: input.evidence,
    facts: [...(input.facts ?? [])],
    ...(input.buyerScreenshot
      ? { buyerScreenshot: input.buyerScreenshot }
      : {}),
    status: 'pending',
    comment: null,
    decidedBy: null,
    createdAt: now.toISOString(),
    decidedAt: null,
    decideBy: contract.decideBy,
    defaultDecision: contract.defaultDecision,
    resolution: null,
    feedback: [],
    feedbackAt: null,
  };
  const inserted = await db
    .insert(ovieOperatingKv)
    .values({ key: `${KEY_PREFIX}${id}`, value: stored, updatedAt: now })
    .onConflictDoNothing({ target: ovieOperatingKv.key })
    .returning({ key: ovieOperatingKv.key });
  if (inserted.length === 1)
    return { outcome: 'created', card: toCard(stored) };

  for (let attempt = 0; attempt < CARD_WRITE_ATTEMPTS; attempt += 1) {
    const existing = await readStoredRow(id);
    if (!existing) {
      throw new Error('Summer card insert conflicted without an existing row');
    }
    if (existing.card.payloadDigest === stored.payloadDigest) {
      return { outcome: 'replayed', card: toCard(existing.card) };
    }
    if (!options.revisePending || existing.card.status !== 'pending') {
      return { outcome: 'conflict' };
    }
    const next: StoredCard = {
      ...stored,
      createdAt: existing.card.createdAt,
      decideBy: existing.card.decideBy,
      feedback: existing.card.feedback,
      feedbackAt: existing.card.feedbackAt,
    };
    if (await replaceStoredCard(id, existing.raw, next, now)) {
      return { outcome: 'revised', card: toCard(next) };
    }
  }
  throw new Error(`Summer card ${id} kept changing while it was revised`);
}

export async function listSummerCards(options: {
  readonly status: 'pending' | 'decided' | 'all';
  readonly since?: string;
  readonly feedbackSince?: string;
  readonly limit?: number;
}): Promise<SummerCard[]> {
  const status = drizzleSql`${ovieOperatingKv.value}->>'status'`;
  const createdAt = drizzleSql`${ovieOperatingKv.value}->>'createdAt'`;
  const feedbackAt = drizzleSql`${ovieOperatingKv.value}->>'feedbackAt'`;
  const query = db
    .select({ value: ovieOperatingKv.value })
    .from(ovieOperatingKv)
    .where(
      and(
        like(ovieOperatingKv.key, `${KEY_PREFIX}%`),
        options.status === 'pending'
          ? drizzleSql`${status} = 'pending'`
          : undefined,
        options.status === 'decided'
          ? drizzleSql`${status} <> 'pending'`
          : undefined,
        // createdAt is always toISOString(), so text order is time order.
        options.since
          ? drizzleSql`${createdAt} >= ${new Date(options.since).toISOString()}`
          : undefined,
        // feedbackAt is toISOString() too; NULL never matches.
        options.feedbackSince
          ? drizzleSql`${feedbackAt} >= ${new Date(options.feedbackSince).toISOString()}`
          : undefined
      )
    )
    .orderBy(desc(createdAt));
  const rows = await (options.limit === undefined
    ? query
    : query.limit(options.limit));
  return rows.flatMap(row => {
    const parsed = storedCardSchema.safeParse(row.value);
    return parsed.success ? [toCard(parsed.data)] : [];
  });
}

export type SummerCardDecisionResult =
  | { readonly outcome: 'decided'; readonly card: SummerCard }
  | { readonly outcome: 'already_decided'; readonly card: SummerCard }
  | { readonly outcome: 'not_found' };

interface SummerCardDecisionInput {
  readonly id: string;
  readonly decision: 'approve' | 'reject';
  readonly comment: string | null;
  readonly decidedBy: string | null;
  readonly resolution?: 'founder' | 'default';
}

/** Both entry points commit through the same raw-record compare-and-set. */
async function saveSummerCardDecision(
  input: SummerCardDecisionInput,
  current: StoredCardRow,
  now: Date,
  nativeDecisionRevision?: string
) {
  const next: StoredCard = {
    ...current.card,
    status: input.decision === 'approve' ? 'approved' : 'rejected',
    comment: input.comment,
    decidedBy: input.decidedBy,
    decidedAt: now.toISOString(),
    resolution: input.resolution ?? 'founder',
    ...(nativeDecisionRevision ? { nativeDecisionRevision } : {}),
  };
  const saved = await replaceStoredCard(input.id, current.raw, next, now);
  return saved ? next : null;
}

/** Decisions are final: a compare-and-set moves a pending card exactly once. */
export async function decideSummerCard(
  input: SummerCardDecisionInput,
  now = new Date()
): Promise<SummerCardDecisionResult> {
  // A revision may land between the read and the write; the card is then still
  // pending and the decision applies to it, so only a real decision wins.
  for (let attempt = 0; attempt < CARD_WRITE_ATTEMPTS; attempt += 1) {
    const current = await readStoredRow(input.id);
    if (!current) return { outcome: 'not_found' };
    if (current.card.status !== 'pending') {
      return { outcome: 'already_decided', card: toCard(current.card) };
    }

    if (
      current.card.buyerScreenshot &&
      (input.resolution === 'default' ||
        Date.parse(effectiveSummerCardDeadline(current.card)) <=
          now.getTime() ||
        !isFreshSummerBuyerScreenshot(current.card.buyerScreenshot, now))
    ) {
      return { outcome: 'not_found' };
    }

    const next = await saveSummerCardDecision(input, current, now);
    if (next) return { outcome: 'decided', card: toCard(next) };
  }
  throw new Error(`Summer card ${input.id} kept changing while it was decided`);
}

/** Bound to the exact source revision so a queue retry cannot repeat a write. */
export async function decideNativeSummerCard(
  input: Pick<SummerCardDecisionInput, 'id' | 'decision' | 'decidedBy'> & {
    readonly revision: string;
  },
  now = new Date()
): Promise<NativeSummerCardDecision> {
  const current = await readStoredRow(input.id);
  if (!current) return { outcome: 'closed' };
  const card = toCard(current.card);
  if (!supportsNativeSummerDecision(card)) return { outcome: 'unsupported' };

  if (card.status !== 'pending') {
    return replayNativeSummerDecision(current.card, input);
  }
  const revisionStatus = checkNativeSummerCardRevision(
    card,
    input.revision,
    now
  );
  if (revisionStatus !== 'current') return { outcome: revisionStatus };

  const saved = await saveSummerCardDecision(
    { ...input, comment: null },
    current,
    now,
    input.revision
  );
  return saved
    ? { outcome: 'recorded', duplicate: false }
    : replayNativeSummerDecision(await readStoredCard(input.id), input);
}

export const SUMMER_CARD_SUPERSEDER = 'premise-superseded';
export type SummerCardSupersedeResult =
  | { readonly outcome: 'superseded'; readonly card: SummerCard }
  | { readonly outcome: 'already_decided'; readonly card: SummerCard }
  | { readonly outcome: 'reserved'; readonly kind: string }
  | { readonly outcome: 'not_found' };

/**
 * Closes a pending ask whose premise is gone (a human hold that no longer exists, a decision another
 * decision replaced). The system records the close with a reason; nobody decides on the founder's
 * behalf, nothing is approved, and no action follows. Spend, outbound and cards that explicitly
 * require a founder decision are never superseded this way.
 */
export async function supersedeSummerCard(
  input: { readonly id: string; readonly reason: string },
  now = new Date()
): Promise<SummerCardSupersedeResult> {
  const current = await readStoredRow(input.id);
  if (!current) return { outcome: 'not_found' };
  if (current.card.status !== 'pending') {
    return { outcome: 'already_decided', card: toCard(current.card) };
  }
  if (
    current.card.kind === 'spend' ||
    current.card.kind === 'outbound' ||
    current.card.defaultDecision === 'none'
  ) {
    return { outcome: 'reserved', kind: current.card.kind };
  }
  const result = await decideSummerCard(
    {
      id: input.id,
      decision: 'reject',
      comment: `Closed by the system, premise superseded: ${input.reason}. No action taken.`,
      decidedBy: SUMMER_CARD_SUPERSEDER,
      resolution: 'default',
    },
    now
  );
  if (result.outcome === 'decided') {
    return { outcome: 'superseded', card: result.card };
  }
  return result.outcome === 'already_decided'
    ? { outcome: 'already_decided', card: result.card }
    : { outcome: 'not_found' };
}

export type SummerCardDefaultsResult = {
  readonly checked: number;
  readonly defaulted: number;
  readonly approvedByDefault: number;
  readonly rejectedByDefault: number;
  readonly raced: number;
  readonly cardIds: readonly string[];
};

/**
 * Applies each overdue card's declared default. The founder still wins a race:
 * the same compare-and-set as a manual decision moves the card at most once.
 */
export async function applySummerCardDefaults(
  now = new Date(),
  limit = 100
): Promise<SummerCardDefaultsResult> {
  const pending = await listSummerCards({ status: 'pending', limit });
  // `none` cards never settle themselves; they escalate on Home instead.
  const due = pending.filter(
    (card): card is typeof card & { defaultDecision: 'approve' | 'reject' } =>
      card.defaultDecision !== 'none' &&
      Date.parse(card.decideBy) <= now.getTime()
  );
  let approvedByDefault = 0;
  let rejectedByDefault = 0;
  let raced = 0;
  const cardIds: string[] = [];
  for (const card of due) {
    const result = await decideSummerCard(
      {
        id: card.id,
        decision: card.defaultDecision,
        comment: `Decided by default at the ${card.decideBy} deadline: ${
          card.defaultIfSilent ?? 'no action is taken'
        }`,
        decidedBy: SUMMER_CARD_DEFAULT_DECIDER,
        resolution: 'default',
      },
      now
    );
    if (result.outcome !== 'decided') {
      raced += 1;
      continue;
    }
    cardIds.push(card.id);
    if (card.defaultDecision === 'approve') approvedByDefault += 1;
    else rejectedByDefault += 1;
  }
  return {
    checked: pending.length,
    defaulted: cardIds.length,
    approvedByDefault,
    rejectedByDefault,
    raced,
    cardIds,
  };
}

export type SummerCardFeedbackResult =
  | { readonly outcome: 'recorded'; readonly card: SummerCard }
  | { readonly outcome: 'pending'; readonly card: SummerCard }
  | { readonly outcome: 'not_found' }
  | { readonly outcome: 'conflict' };

/**
 * Post-ship feedback hook: the founder can comment on any decided card,
 * including one settled by default. It never changes the decision; Summer
 * reads it (`feedbackSince`) and files the revision.
 */
export async function recordSummerCardFeedback(
  input: { readonly id: string; readonly comment: string },
  now = new Date()
): Promise<SummerCardFeedbackResult> {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const current = await readStoredRow(input.id);
    if (!current) return { outcome: 'not_found' };
    if (current.card.status === 'pending') {
      return { outcome: 'pending', card: toCard(current.card) };
    }
    const at = now.toISOString();
    const next: StoredCard = {
      ...current.card,
      feedback: [
        ...current.card.feedback,
        { comment: input.comment, at },
      ].slice(-SUMMER_CARD_MAX_FEEDBACK),
      feedbackAt: at,
    };
    if (await replaceStoredCard(input.id, current.raw, next, now)) {
      return { outcome: 'recorded', card: toCard(next) };
    }
  }
  return { outcome: 'conflict' };
}

import { z } from 'zod';
import { DECISION_CARD_COPY_LIMITS } from './decision-card-copy';
import {
  SHIP_CONFIDENCES,
  SHIP_RISKS,
  type ShipConfidence,
  type ShipRisk,
  shipPolicy,
} from './ship-policy';

/** Summer ↔ Jovie contract v1: approval cards in the admin Ovie inbox. */

export const SUMMER_CARD_MAX_BODY_BYTES = 32 * 1024;

/**
 * Default-plus-deadline contract (canon/FLEET.md, EVENT 2026-10-20): no ask
 * waits on the founder forever. Every card carries a deadline; at the deadline
 * its declared default is recorded as the decision and Summer acts on it.
 */
export const SUMMER_CARD_DEFAULT_WINDOW_MS = 48 * 60 * 60 * 1000;
export const SUMMER_CARD_MAX_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
export const SUMMER_CARD_DEFAULT_DECIDER = 'default-on-expiry';
export const SUMMER_CARD_MAX_FEEDBACK = 20;

/**
 * What the deadline records. `none` opts a card out of the default entirely:
 * it never settles itself and escalates on Home instead (claim verification:
 * auto-reject would turn away a paying customer, auto-approve would defeat
 * the guard; coordinator decision 2026-10-21).
 */
export type SummerCardDefaultDecision = 'approve' | 'reject' | 'none';

/** No-default cards re-surface at the top of Home at these ages. */
export const SUMMER_CARD_ESCALATION_HOURS = [24, 48] as const;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform(value => (value ? value : null));

/** An existing private Visual QA capture. The image route applies operator access. */
export const summerBuyerScreenshotSchema = z
  .object({
    screenId: z
      .string()
      .regex(/^[a-z0-9-]+\/[a-z0-9-]+$/u)
      .max(100),
    screenName: z.string().trim().min(1).max(100),
    capturedAt: z.iso.datetime(),
    runId: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/u),
    surfaceId: z.string().regex(/^[A-Za-z0-9_-]{1,80}$/u),
  })
  .strict();

export type SummerBuyerScreenshot = z.infer<typeof summerBuyerScreenshotSchema>;

export function summerBuyerScreenshotHref(
  capture: SummerBuyerScreenshot
): string {
  return `/api/admin/hud/visual-qa/${capture.runId}/${capture.surfaceId}/after`;
}

export function isFreshSummerBuyerScreenshot(
  capture: SummerBuyerScreenshot,
  now: Date
): boolean {
  const age = now.getTime() - Date.parse(capture.capturedAt);
  return age >= 0 && age < 7 * 24 * 60 * 60 * 1000;
}

export const summerCardInputSchema = z
  .object({
    idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{8,128}$/u),
    kind: z.enum(['outbound', 'spend', 'taste', 'decision']),
    product: z.enum(['jov', 'lyb', 'company']),
    title: z.string().trim().min(1).max(120),
    body: z.string().trim().min(1).max(4000),
    recommendation: z.string().trim().min(1).max(500),
    defaultIfSilent: optionalText(300),
    recipient: optionalText(200),
    amountUsd: z
      .number()
      .nonnegative()
      .max(1_000_000_000)
      .optional()
      .transform(value => value ?? null),
    preflightReceiptId: z
      .string()
      .regex(/^spf_[0-9a-f]{32}$/u)
      .nullable()
      .default(null),
    evidence: z
      .array(z.url({ protocol: /^https$/u }).max(2048))
      .max(16)
      .default([]),
    /**
     * The 1-3 facts the decision turns on, one line each. The card face shows
     * these, not `body` (`jovie.decision-card-copy/v1`).
     */
    facts: z
      .array(z.string().trim().min(1).max(DECISION_CARD_COPY_LIMITS.fact))
      .max(DECISION_CARD_COPY_LIMITS.facts)
      .default([]),
    buyerScreenshot: summerBuyerScreenshotSchema.optional(),
    /** When the default applies. Omitted: 48 hours after filing; capped at 14 days. */
    decideBy: z
      .string()
      .datetime({ offset: true })
      .optional()
      .transform(value => (value ? new Date(value).toISOString() : null)),
    /** What the deadline records. Omitted: `reject`, so silence never acts. */
    defaultDecision: z
      .enum(['approve', 'reject', 'none'])
      .optional()
      .transform(value => value ?? null),
    /**
     * Risk and confidence (`jovie.ship-policy/v1`). Declared together and
     * with no `decideBy`/`defaultDecision`, they set the card's deadline and
     * default instead: most things ship, outbound and spend never do on
     * silence. Left absent (not null) when undeclared, so cards parsed
     * before these fields existed compare equal on replay.
     */
    risk: z.enum(SHIP_RISKS).optional(),
    confidence: z.enum(SHIP_CONFIDENCES).optional(),
  })
  .strict()
  .refine(card => (card.risk == null) === (card.confidence == null), {
    path: ['confidence'],
    message: 'risk and confidence are declared together',
  })
  .refine(
    card =>
      card.risk == null ||
      (card.decideBy === null &&
        card.defaultDecision === null &&
        card.defaultIfSilent === null),
    {
      path: ['risk'],
      message:
        'declare either risk and confidence or decideBy, defaultDecision and defaultIfSilent, not both; the ship policy writes the silence copy',
    }
  )
  .refine(
    card =>
      !card.buyerScreenshot ||
      (card.kind === 'taste' &&
        card.product === 'jov' &&
        card.defaultDecision === 'none'),
    {
      path: ['buyerScreenshot'],
      message: 'buyer screenshots require a Jovie taste card with no default',
    }
  )
  .refine(card => card.kind !== 'spend' || card.preflightReceiptId, {
    path: ['preflightReceiptId'],
    message: 'spend cards require a purchase-admission preflight receipt',
  })
  .refine(
    card =>
      card.defaultDecision !== 'approve' ||
      (card.kind !== 'spend' && card.kind !== 'outbound'),
    {
      path: ['defaultDecision'],
      message: 'spend and outbound cards never approve by default',
    }
  )
  .refine(card => card.defaultDecision === null || card.defaultIfSilent, {
    path: ['defaultIfSilent'],
    message: 'a declared default must say what happens if silent',
  });

/** Code-built cards (claim review, spend preflight, recovery) may omit facts. */
export type SummerCardInput = Omit<
  z.infer<typeof summerCardInputSchema>,
  'facts' | 'risk' | 'confidence'
> & {
  readonly facts?: readonly string[];
  readonly risk?: ShipRisk | null;
  readonly confidence?: ShipConfidence | null;
};

export const summerCardDecisionSchema = z
  .object({
    decision: z.enum(['approve', 'reject']),
    comment: z.string().max(2000).optional(),
  })
  .strict();

export const summerCardFeedbackSchema = z
  .object({ comment: z.string().trim().min(1).max(2000) })
  .strict();

export const summerCardListQuerySchema = z.object({
  status: z.enum(['pending', 'decided', 'all']).default('pending'),
  since: z.string().datetime({ offset: true }).optional(),
  /** Cards with post-decision founder feedback recorded at or after this time. */
  feedbackSince: z.string().datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export type SummerCardStatus = 'pending' | 'approved' | 'rejected';

export type SummerCard = {
  readonly id: string;
  readonly idempotencyKey: string;
  readonly kind: SummerCardInput['kind'];
  readonly product: SummerCardInput['product'];
  readonly title: string;
  readonly body: string;
  readonly recommendation: string;
  readonly defaultIfSilent: string | null;
  readonly recipient: string | null;
  readonly amountUsd: number | null;
  readonly preflightReceiptId?: string | null;
  readonly evidence: readonly string[];
  /** Filed facts; empty on cards filed before the copy contract. */
  readonly facts?: readonly string[];
  readonly buyerScreenshot?: SummerBuyerScreenshot;
  readonly status: SummerCardStatus;
  readonly comment: string | null;
  readonly createdAt: string;
  readonly decidedAt: string | null;
  /** Effective deadline: the stored one, or 48 hours after filing for legacy cards. */
  readonly decideBy: string;
  readonly defaultDecision: SummerCardDefaultDecision;
  /** Who settled it: the founder, or the default at the deadline. */
  readonly resolution: 'founder' | 'default' | null;
  readonly feedback: readonly SummerCardFeedback[];
  readonly feedbackAt: string | null;
};

/** One fresh, unanswered buyer check enters the queue at a time. */
export function pendingSummerInboxCards(
  cards: readonly SummerCard[],
  now: Date
): SummerCard[] {
  const pending = cards.filter(card => card.status === 'pending');
  const buyer = pending
    .filter(
      card =>
        card.buyerScreenshot &&
        Date.parse(card.decideBy) > now.getTime() &&
        isFreshSummerBuyerScreenshot(card.buyerScreenshot, now)
    )
    .sort(
      (a, b) =>
        a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)
    )[0];
  return pending.filter(card => !card.buyerScreenshot || card === buyer);
}

export type SummerCardFeedback = {
  readonly comment: string;
  readonly at: string;
};

/**
 * The deadline and default a card is filed with. Kinds that spend or speak
 * outward default to `reject` unless told otherwise, and the input schema
 * forbids them from defaulting to `approve`.
 */
export function summerCardDecisionContract(
  input: Pick<
    SummerCardInput,
    'decideBy' | 'defaultDecision' | 'kind' | 'risk' | 'confidence'
  >,
  createdAt: Date
): {
  decideBy: string;
  defaultDecision: SummerCardDefaultDecision;
  /** Set when the ship policy chose the default; the card's silence copy. */
  policyDefaultIfSilent: string | null;
} {
  const filed = createdAt.getTime();
  if (
    input.risk &&
    input.confidence &&
    input.decideBy === null &&
    input.defaultDecision === null
  ) {
    const policy = shipPolicy({
      kind: input.kind,
      risk: input.risk,
      confidence: input.confidence,
    });
    return {
      decideBy: new Date(
        filed + policy.waitHours * 60 * 60 * 1000
      ).toISOString(),
      defaultDecision: policy.defaultDecision,
      policyDefaultIfSilent: policy.defaultIfSilent,
    };
  }
  const requested = input.decideBy
    ? Date.parse(input.decideBy)
    : filed + SUMMER_CARD_DEFAULT_WINDOW_MS;
  const bounded = Math.min(
    Math.max(requested, filed),
    filed + SUMMER_CARD_MAX_WINDOW_MS
  );
  return {
    decideBy: new Date(bounded).toISOString(),
    defaultDecision: input.defaultDecision ?? 'reject',
    policyDefaultIfSilent: null,
  };
}

/** Legacy cards filed before the contract get the default window from filing. */
export function effectiveSummerCardDeadline(card: {
  readonly decideBy: string | null;
  readonly createdAt: string;
}): string {
  return (
    card.decideBy ??
    new Date(
      Date.parse(card.createdAt) + SUMMER_CARD_DEFAULT_WINDOW_MS
    ).toISOString()
  );
}

export const SUMMER_CARD_ID_PATTERN = /^sc_[0-9a-f]{32}$/u;

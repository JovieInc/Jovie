import { z } from 'zod';
import {
  effectiveSummerCardDeadline,
  type SummerCard,
  summerBuyerScreenshotSchema,
} from './summer-cards';

export const storedCardSchema = z.object({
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

export type StoredCard = z.infer<typeof storedCardSchema>;
export function toCard(stored: StoredCard): SummerCard {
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

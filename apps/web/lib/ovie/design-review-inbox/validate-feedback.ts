import { z } from 'zod';
import { REVIEW_INBOX_MARK_LIMITS } from '@/lib/ovie/review-inbox/contract';
import { getDesignReviewInboxItem } from './catalog';
import {
  DESIGN_REVIEW_FEEDBACK_CONTRACT,
  type DesignReviewFeedbackBody,
} from './contract';

const unit = z.number().min(0).max(1);

const pinSchema = z.object({
  id: z.string(),
  assetDigest: z.string(),
  revision: z.string(),
  x: unit,
  y: unit,
  note: z.string().max(REVIEW_INBOX_MARK_LIMITS.noteChars),
});

const strokeSchema = z.object({
  id: z.string(),
  assetDigest: z.string(),
  revision: z.string(),
  points: z
    .array(z.tuple([unit, unit]))
    .min(2)
    .max(REVIEW_INBOX_MARK_LIMITS.pointsPerStroke),
});

export const designReviewFeedbackBodySchema = z.object({
  contract: z.literal(DESIGN_REVIEW_FEEDBACK_CONTRACT),
  itemId: z.string(),
  actionId: z.string().min(1),
  pins: z.array(pinSchema).max(REVIEW_INBOX_MARK_LIMITS.pins),
  strokes: z.array(strokeSchema).max(REVIEW_INBOX_MARK_LIMITS.strokes),
  notes: z.string().max(REVIEW_INBOX_MARK_LIMITS.commentChars).optional(),
});

export function validateDesignReviewMarks(
  body: DesignReviewFeedbackBody
): string | null {
  const item = getDesignReviewInboxItem(body.itemId);
  if (!item) return 'Unknown capture item.';
  if (!body.pins.length && !body.strokes.length) {
    return 'Place a pin or draw on the capture before sending feedback.';
  }
  for (const mark of [...body.pins, ...body.strokes]) {
    if (
      mark.assetDigest !== item.contentDigest ||
      mark.revision !== item.revision
    ) {
      return 'Marks must bind to the active capture bytes.';
    }
  }
  return null;
}

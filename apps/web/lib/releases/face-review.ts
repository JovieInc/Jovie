import { z } from 'zod';

const faceNumber = z.coerce.number().int().min(1).max(100);
const approvalStatus = z.enum(['approved', 'unapproved']);

export const faceReviewInput = z.object({
  faceNumber,
  status: approvalStatus,
  artworkKey: z.string().regex(/^[a-f0-9]{64}$/),
});

export const faceReviewRecordsKey = 'artworkFaceReview';

const faceReviewRecords = z.record(
  z.string().regex(/^(?:[1-9][0-9]?|100)$/),
  z.object({
    status: approvalStatus,
    recordedAt: z.string().datetime(),
  })
);

export function readFaceReview(value: unknown, artworkKey: string) {
  const result = z
    .object({ artworkKey: z.literal(artworkKey), faces: faceReviewRecords })
    .safeParse(value);

  return Object.entries(result.success ? result.data.faces : {})
    .map(([number, face]) => ({ number: Number(number), ...face }))
    .sort((left, right) => left.number - right.number);
}

import { z } from 'zod';

export const artworkFaceReviewKey = 'canvasArtworkFaceReview';

const faceSchema = z.object({
  label: z.string().trim().min(1).max(120),
  decision: z.enum(['pending', 'approved', 'swap', 'remove']),
});

const assessmentSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('no-faces') }),
  z.object({
    kind: z.literal('faces'),
    faces: z.array(faceSchema).min(1).max(50),
  }),
]);

export const artworkFaceReviewInput = z.object({
  artworkUrl: z.string().min(1).max(4096),
  assessment: assessmentSchema,
});

const storedReviewSchema = artworkFaceReviewInput.extend({
  reviewedAt: z.string().datetime(),
});

export type ArtworkFaceReview = z.infer<typeof storedReviewSchema>;
export type ArtworkFaceAssessment = ArtworkFaceReview['assessment'];
export type ArtworkFace = z.infer<typeof faceSchema>;

export function readArtworkFaceReview(
  metadata: Record<string, unknown> | null,
  artworkUrl: string
): ArtworkFaceReview | null {
  const review = storedReviewSchema.safeParse(metadata?.[artworkFaceReviewKey]);
  return review.success && review.data.artworkUrl === artworkUrl
    ? review.data
    : null;
}

export function isArtworkClearedForCanvas(review: ArtworkFaceReview | null) {
  return (
    review !== null &&
    (review.assessment.kind === 'no-faces' ||
      review.assessment.faces.every(face => face.decision === 'approved'))
  );
}

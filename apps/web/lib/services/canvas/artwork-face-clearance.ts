import type { ArtworkFaceReview } from './artwork-face-review';

export function isArtworkClearedForCanvas(review: ArtworkFaceReview | null) {
  return (
    review !== null &&
    (review.assessment.kind === 'no-faces' ||
      review.assessment.faces.every(face => face.decision === 'approved'))
  );
}

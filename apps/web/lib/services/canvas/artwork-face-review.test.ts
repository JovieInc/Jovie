import { describe, expect, it } from 'vitest';
import { isArtworkClearedForCanvas } from './artwork-face-clearance';
import {
  artworkFaceReviewKey,
  readArtworkFaceReview,
} from './artwork-face-review';

const artworkUrl = 'https://example.com/artwork.jpg';
const reviewedAt = '2026-12-08T12:00:00.000Z';

function review(assessment: unknown, currentArtwork = artworkUrl) {
  return readArtworkFaceReview(
    { [artworkFaceReviewKey]: { artworkUrl, assessment, reviewedAt } },
    currentArtwork
  );
}

describe('Canvas artwork face review', () => {
  it('requires a review for the current artwork', () => {
    expect(
      isArtworkClearedForCanvas(readArtworkFaceReview({}, artworkUrl))
    ).toBe(false);
    expect(
      isArtworkClearedForCanvas(
        review({ kind: 'no-faces' }, artworkUrl + '?v=2')
      )
    ).toBe(false);
  });

  it('clears artwork explicitly reviewed as having no faces', () => {
    expect(isArtworkClearedForCanvas(review({ kind: 'no-faces' }))).toBe(true);
  });

  it('requires every listed face to have permission', () => {
    const approved = { label: 'Center', decision: 'approved' };
    expect(
      isArtworkClearedForCanvas(review({ kind: 'faces', faces: [approved] }))
    ).toBe(true);

    for (const decision of ['pending', 'swap', 'remove']) {
      expect(
        isArtworkClearedForCanvas(
          review({
            kind: 'faces',
            faces: [approved, { label: 'Right', decision }],
          })
        )
      ).toBe(false);
    }
  });

  it('blocks empty and malformed face lists', () => {
    expect(
      isArtworkClearedForCanvas(review({ kind: 'faces', faces: [] }))
    ).toBe(false);
    expect(
      isArtworkClearedForCanvas(
        review({ kind: 'faces', faces: [{ label: ' ', decision: 'approved' }] })
      )
    ).toBe(false);
  });
});

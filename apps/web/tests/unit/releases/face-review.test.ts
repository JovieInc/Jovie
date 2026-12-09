import { describe, expect, it } from 'vitest';
import { faceReviewInput, readFaceReview } from '@/lib/releases/face-review';

const artworkKey = 'a'.repeat(64);
const recordedAt = '2026-12-08T00:00:00.000Z';

describe('release artwork face review', () => {
  it('returns explicit statuses in face-number order for the current artwork', () => {
    expect(
      readFaceReview(
        {
          artworkKey,
          faces: {
            10: { status: 'unapproved', recordedAt },
            2: { status: 'approved', recordedAt },
          },
        },
        artworkKey
      )
    ).toEqual([
      { number: 2, status: 'approved', recordedAt },
      { number: 10, status: 'unapproved', recordedAt },
    ]);
  });

  it('discards legacy, changed and malformed artwork reviews', () => {
    expect(readFaceReview(undefined, artworkKey)).toEqual([]);
    expect(
      readFaceReview(
        {
          artworkKey: 'b'.repeat(64),
          faces: { 1: { status: 'approved', recordedAt } },
        },
        artworkKey
      )
    ).toEqual([]);
    expect(
      readFaceReview(
        { artworkKey, faces: { 1: { status: 'pending', recordedAt } } },
        artworkKey
      )
    ).toEqual([]);
  });

  it.each(['0', '1.5', '101', '', null])(
    'rejects face number %s',
    faceNumber => {
      expect(
        faceReviewInput.safeParse({
          faceNumber,
          status: 'approved',
          artworkKey,
        }).success
      ).toBe(false);
    }
  );

  it('accepts a numbered face with current artwork and an explicit status', () => {
    expect(
      faceReviewInput.parse({
        faceNumber: '1',
        status: 'unapproved',
        artworkKey,
      })
    ).toEqual({ faceNumber: 1, status: 'unapproved', artworkKey });
  });
});

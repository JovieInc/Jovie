import { describe, expect, it } from 'vitest';
import { planReleaseRights } from './plan';

const requestedAt = Date.UTC(2026, 11, 5);
const deadline = Date.UTC(2026, 11, 8);
const review = {
  requestedAt,
  faces: [
    { id: 'host', name: 'Host', acceptedAt: requestedAt + 1 },
    { id: 'guest', name: 'Guest', acceptedAt: null },
  ],
  scenes: [
    { id: 'intro', original: { assetId: 'a', faceIds: ['host'] } },
    {
      id: 'interview',
      original: { assetId: 'b', faceIds: ['host', 'guest'] },
      replacement: { assetId: 'c', faceIds: ['host'] },
    },
    {
      id: 'outro',
      original: { assetId: 'd', faceIds: ['guest'] },
      replacement: { assetId: 'e', faceIds: ['unknown'] },
    },
  ],
};

describe('planReleaseRights', () => {
  it('lists both approval groups and holds the cut until the deadline', () => {
    const plan = planReleaseRights(review, deadline - 1);
    expect(plan.deadline).toBe(deadline);
    expect(plan.approved.map(({ id }) => id)).toEqual(['host']);
    expect(plan.unapproved.map(({ id }) => id)).toEqual(['guest']);
    expect(plan.scenes.map(({ action }) => action)).toEqual([
      'original',
      'hold',
      'hold',
    ]);
    expect(plan.publishableAssetIds).toBeNull();
  });

  it('at the deadline swaps in a cleared replacement and removes an uncleared scene', () => {
    const plan = planReleaseRights(review, deadline);
    expect(plan.scenes).toEqual([
      { sceneId: 'intro', action: 'original', assetId: 'a' },
      { sceneId: 'interview', action: 'swap', assetId: 'c' },
      { sceneId: 'outro', action: 'remove' },
    ]);
    expect(plan.publishableAssetIds).toEqual(['a', 'c']);
  });

  it('keeps the originals when everyone accepts before the deadline', () => {
    const accepted = {
      ...review,
      faces: review.faces.map(face => ({ ...face, acceptedAt: deadline - 1 })),
    };
    expect(
      planReleaseRights(accepted, deadline - 1).publishableAssetIds
    ).toEqual(['a', 'b', 'd']);
  });

  it.each([requestedAt - 1, deadline, deadline + 1])(
    'keeps the fallback cut when the acceptance time is outside the window (%s)',
    acceptedAt => {
      const updated = {
        ...review,
        faces: review.faces.map(face =>
          face.id === 'guest' ? { ...face, acceptedAt } : face
        ),
      };
      expect(
        planReleaseRights(updated, deadline + 2).publishableAssetIds
      ).toEqual(['a', 'c']);
    }
  );

  it('ignores acceptance receipts that are ahead of the evaluation clock', () => {
    const updated = {
      ...review,
      faces: review.faces.map(face => ({ ...face, acceptedAt: deadline - 1 })),
    };
    expect(
      planReleaseRights(updated, deadline - 2).publishableAssetIds
    ).toBeNull();
  });

  it('leaves no publishable cut when all scenes are removed', () => {
    const uncleared = { ...review, faces: [] };
    expect(
      planReleaseRights(uncleared, deadline).publishableAssetIds
    ).toBeNull();
  });

  it('allows a face-free replacement and rejects an invalid evaluation clock', () => {
    const faceFree = {
      ...review,
      scenes: [
        {
          id: 'interview',
          original: { assetId: 'b', faceIds: ['guest'] },
          replacement: { assetId: 'c', faceIds: [] },
        },
      ],
    };
    expect(planReleaseRights(faceFree, deadline).publishableAssetIds).toEqual([
      'c',
    ]);
    expect(() => planReleaseRights(review, Number.NaN)).toThrow(RangeError);
  });
});

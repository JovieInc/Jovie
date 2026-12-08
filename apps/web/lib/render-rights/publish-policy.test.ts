import { describe, expect, it } from 'vitest';
import { evaluatePublishRights, type RightsApproval } from './publish-policy';

const candidate = {
  pieceRevisionId: 'first-cut',
  platform: 'youtube',
  evaluatedAtMs: 1000,
  constraints: { platform: 'cleared', piece: 'cleared' },
  footage: {
    faceInventoryComplete: true,
    realFaces: [{ personId: 'guest' }],
    containsGeneratedFootage: false,
    generatedFootageDisclosed: false,
  },
  requiredCollaboratorIds: [],
  approvals: [],
} as const;

const release: RightsApproval = {
  kind: 'talent-release',
  personId: 'guest',
  pieceRevisionId: candidate.pieceRevisionId,
  platform: candidate.platform,
  acceptedAtMs: 1100,
};

describe('evaluatePublishRights', () => {
  it('allows a verified cut without the guest and clears the original cut after late acceptance', () => {
    expect(
      evaluatePublishRights({ ...candidate, approvals: [release] })
    ).toEqual([{ reason: 'missing-talent-release', personId: 'guest' }]);
    expect(
      evaluatePublishRights({
        ...candidate,
        footage: { ...candidate.footage, realFaces: [] },
      })
    ).toEqual([]);
    expect(
      evaluatePublishRights({
        ...candidate,
        evaluatedAtMs: 1100,
        approvals: [release],
      })
    ).toEqual([]);
  });

  it.each([
    { pieceRevisionId: 'second-cut' },
    { platform: 'instagram' },
    { personId: 'other-guest' },
  ])('ignores an acceptance for different rights scope (%j)', scope => {
    expect(
      evaluatePublishRights({
        ...candidate,
        evaluatedAtMs: 1100,
        approvals: [{ ...release, ...scope }],
      })
    ).toEqual([{ reason: 'missing-talent-release', personId: 'guest' }]);
  });

  it('requires each shared-media collaborator to sign off or have a release', () => {
    const shared = {
      ...candidate,
      evaluatedAtMs: 1100,
      requiredCollaboratorIds: ['guest', 'camera-operator'],
      approvals: [release],
    };
    expect(evaluatePublishRights(shared)).toEqual([
      { reason: 'missing-collaborator-approval', personId: 'camera-operator' },
    ]);
    expect(
      evaluatePublishRights({
        ...shared,
        approvals: [
          release,
          {
            ...release,
            kind: 'collaborator-signoff',
            personId: 'camera-operator',
          },
        ],
      })
    ).toEqual([]);
    expect(
      evaluatePublishRights({
        ...shared,
        requiredCollaboratorIds: ['guest'],
        approvals: [{ ...release, kind: 'collaborator-signoff' }],
      })
    ).toEqual([{ reason: 'missing-talent-release', personId: 'guest' }]);
  });

  it('blocks unchecked constraints, unidentified faces and undisclosed generated footage', () => {
    expect(
      evaluatePublishRights({
        ...candidate,
        constraints: { platform: 'unchecked', piece: 'blocked' },
        footage: {
          ...candidate.footage,
          realFaces: [{ personId: null }],
          containsGeneratedFootage: true,
        },
      })
    ).toEqual([
      { reason: 'platform-constraints' },
      { reason: 'piece-constraints' },
      { reason: 'incomplete-face-inventory' },
      { reason: 'generated-footage-undisclosed' },
    ]);
  });

  it('requires an examined output even when the face list is empty', () => {
    expect(
      evaluatePublishRights({
        ...candidate,
        footage: {
          ...candidate.footage,
          faceInventoryComplete: false,
          realFaces: [],
        },
      })
    ).toEqual([{ reason: 'incomplete-face-inventory' }]);
  });
});

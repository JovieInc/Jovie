import { expect, it } from 'vitest';
import { proofReviewLines } from '@/lib/claim/artist-proof';
import { CLAIM_VERIFICATION_CARD_PREFIX } from '@/lib/claim/claim-verification';
import { projectSummerInbox } from './inbox';
import type { SummerCard } from './summer-cards';

const NOW = '2026-10-02T10:00:00.000Z';
const card: SummerCard = {
  id: 'card',
  idempotencyKey: 'card-key',
  kind: 'decision',
  product: 'jov',
  title: 'Verify artist claim',
  body: 'Artist claim',
  recommendation: 'Check the proof',
  defaultIfSilent: 'Stays pending',
  recipient: null,
  amountUsd: null,
  evidence: [],
  status: 'pending',
  comment: null,
  createdAt: NOW,
  decidedAt: null,
  decideBy: '2026-10-04T10:00:00.000Z',
  defaultDecision: 'none',
  resolution: null,
  feedback: [],
  feedbackAt: null,
};
const proofLine = proofReviewLines({
  status: 'pending_verification',
  proofCode: 'jovie-verify-abc',
  proofPlace: 'x_bio',
  proofSentAt: NOW,
} as Parameters<typeof proofReviewLines>[0]).join('\n');
const claimKey = `${CLAIM_VERIFICATION_CARD_PREFIX}profile-1.2`;

it.each([
  ['a claim with no proof yet', { idempotencyKey: claimKey }, undefined],
  [
    'a claim with proof to check',
    { idempotencyKey: claimKey, body: proofLine },
    'profile-1',
  ],
  ['a card that is not a claim', { body: proofLine }, undefined],
])('offers more proof on %s: %#', (_name, fields, profileId) => {
  const [item] = projectSummerInbox(
    [{ ...card, ...fields }],
    new Date(NOW)
  ).cases;
  expect(item).toBeDefined();
  expect(item?.moreProofProfileId).toBe(profileId);
});

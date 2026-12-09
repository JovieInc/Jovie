import { expect, it } from 'vitest';
import { projectSummerInbox } from './inbox';
import type { SummerCard } from './summer-cards';

it('offers one buyer check at a time and replaces an expired check without an answer', () => {
  const older: SummerCard = {
    id: 'first-buyer-check',
    idempotencyKey: 'first-buyer-check',
    product: 'jov',
    title: 'Would you buy this?',
    body: 'Review the current screen',
    recommendation: 'Answer Yes or No',
    defaultIfSilent: 'Move to the next check',
    recipient: null,
    amountUsd: null,
    evidence: [],
    status: 'pending',
    comment: null,
    decidedAt: null,
    resolution: null,
    feedback: [],
    feedbackAt: null,
    kind: 'taste',
    defaultDecision: 'none',
    createdAt: '2026-10-02T10:00:00.000Z',
    decideBy: '2026-10-04T10:00:00.000Z',
    buyerScreenshot: {
      screenId: 'landing/homepage',
      screenName: 'Homepage',
      capturedAt: '2026-10-02T10:00:00.000Z',
      runId: 'production-run',
      surfaceId: 'homepage',
    },
  };
  const newer: SummerCard = {
    ...older,
    id: 'next-buyer-check',
    createdAt: '2026-10-03T10:00:00.000Z',
    decideBy: '2026-10-05T10:00:00.000Z',
  };
  const cards = [newer, older];
  const active = projectSummerInbox(
    cards,
    new Date('2026-10-03T20:00:00Z')
  ).cases;
  expect(active).toHaveLength(1);
  expect(active[0]).toMatchObject({
    title: 'Would you buy this?',
    escalation: null,
    decisionDefault: null,
    buyerScreenshot: {
      href: '/api/admin/hud/visual-qa/production-run/homepage/after',
      label: 'Homepage',
    },
    decisionTarget: { id: older.id, buyerCheck: true },
  });
  expect(
    projectSummerInbox(cards, new Date('2026-10-04T10:00:00Z')).cases
  ).toMatchObject([{ decisionTarget: { id: newer.id } }]);
});

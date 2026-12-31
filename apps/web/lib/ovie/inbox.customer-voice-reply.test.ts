// @vitest-environment node

import { describe, expect, it } from 'vitest';
import type { OvieCertificationInventory } from './certifications/types';
import { projectOvieInbox } from './inbox';
import type { SummerCard } from './summer-cards';

const inventory: OvieCertificationInventory = {
  contract: 'jovie.ovie-certification-inventory/v1',
  generatedAt: '2026-10-02T10:00:00Z',
  universal: false,
  domains: [],
  rows: [],
  issues: [],
  counts: {
    total: 0,
    working: 0,
    review_ready: 0,
    founder_locked: 0,
    shipped: 0,
    monitored: 0,
  },
  queue: {
    contract: 'jovie.certification-inbox/v1',
    needsYou: [],
    blocked: [],
    stale: [],
    returned: [],
    certified: [],
    superseded: [],
  },
};

const card: SummerCard = {
  id: 'sc_1',
  idempotencyKey: 'card-key',
  kind: 'spend',
  product: 'company',
  title: 'Review purchase',
  body: 'Buy service',
  recommendation: 'Use existing capacity',
  defaultIfSilent: 'Do not spend',
  recipient: 'Vendor',
  amountUsd: 25,
  evidence: ['https://example.com/receipt'],
  status: 'pending',
  comment: null,
  createdAt: inventory.generatedAt,
  decidedAt: null,
  decideBy: '2026-10-22T12:00:00.000Z',
  defaultDecision: 'reject',
  resolution: null,
  feedback: [],
  feedbackAt: null,
};

describe('Ovie inbox customer voice reply projection', () => {
  it('exposes draft edit metadata on pending outbound reply cards', () => {
    const feedbackId = '11111111-2222-4333-8444-555555555555';
    const sha = 'b'.repeat(64);
    const [replyCase] = projectOvieInbox(
      [],
      [
        {
          ...card,
          id: 'sc_reply',
          kind: 'outbound',
          product: 'jov',
          idempotencyKey: `customer-voice-reply-${feedbackId}-${sha}`,
          title: 'Send this reply to the customer?',
          body: 'Hi Sam, thanks for writing in.',
          recipient: 'fan@example.com',
        },
      ],
      inventory
    ).cases;
    expect(replyCase?.customerVoiceReplyEdit).toEqual({
      cardId: 'sc_reply',
      draftBody: 'Hi Sam, thanks for writing in.',
    });
  });
});

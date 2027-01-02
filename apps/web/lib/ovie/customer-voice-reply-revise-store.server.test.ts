// @vitest-environment node

import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { customerVoiceReplyApprovalKey } from '@/lib/customer-voice/approval-key';
import { summerCardId, summerCardPayloadDigest } from './summer-card-digest';
import type { SummerCardInput } from './summer-cards';

type Stored = {
  id: string;
  idempotencyKey: string;
  payloadDigest: string;
  kind: 'outbound';
  product: 'jov';
  title: string;
  body: string;
  recommendation: string;
  defaultIfSilent: string;
  recipient: string;
  status: 'pending' | 'approved' | 'rejected';
  comment: string | null;
  decidedBy: string | null;
  createdAt: string;
  decidedAt: string | null;
  decideBy: string;
  defaultDecision: 'reject';
  resolution: 'founder' | 'default' | null;
  feedback: [];
  feedbackAt: null;
  amountUsd: null;
  preflightReceiptId: null;
  evidence: [];
};

const hoisted = vi.hoisted(() => ({
  row: null as null | { id: string; context: Record<string, unknown> },
  cards: new Map<string, Stored>(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/customer-voice/after-response', () => ({
  runAfterResponse: vi.fn(),
}));
vi.mock('@/lib/approvals/queue.server', () => ({
  approvalQueue: {
    closeForSource: vi.fn(async () => null),
    refill: vi.fn(),
    listOpen: vi.fn(async () => []),
  },
}));
vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => (hoisted.row ? [hoisted.row] : []),
        }),
      }),
    }),
  },
}));
vi.mock('./summer-cards.server', async importOriginal => {
  const actual = await importOriginal<typeof import('./summer-cards.server')>();
  return {
    ...actual,
    getSummerCard: async (id: string) => hoisted.cards.get(id) ?? null,
    listSummerCards: async (options: { status: string }) =>
      [...hoisted.cards.values()].filter(card =>
        options.status === 'pending' ? card.status === 'pending' : true
      ),
    getSummerCardApprovalEvidence: async (id: string) =>
      hoisted.cards.get(id) ?? null,
    submitSummerCard: async (input: SummerCardInput, now: Date) => {
      const id = summerCardId(input.idempotencyKey);
      const stored: Stored = {
        id,
        idempotencyKey: input.idempotencyKey,
        payloadDigest: summerCardPayloadDigest(input),
        kind: 'outbound',
        product: 'jov',
        title: input.title,
        body: input.body,
        recommendation: input.recommendation,
        defaultIfSilent: input.defaultIfSilent ?? 'Keep the draft unsent.',
        recipient: input.recipient ?? '',
        status: 'pending',
        comment: null,
        decidedBy: null,
        createdAt: now.toISOString(),
        decidedAt: null,
        decideBy: now.toISOString(),
        defaultDecision: 'reject',
        resolution: null,
        feedback: [],
        feedbackAt: null,
        amountUsd: null,
        preflightReceiptId: null,
        evidence: [],
      };
      const existing = hoisted.cards.get(id);
      if (!existing) {
        hoisted.cards.set(id, stored);
        return { outcome: 'created' as const, card: stored };
      }
      if (existing.payloadDigest === stored.payloadDigest) {
        return { outcome: 'replayed' as const, card: existing };
      }
      return { outcome: 'conflict' as const };
    },
    decideSummerCard: async (
      input: {
        id: string;
        decision: 'approve' | 'reject';
        comment: string | null;
        decidedBy: string | null;
        resolution?: 'founder' | 'default';
      },
      now: Date
    ) => {
      const current = hoisted.cards.get(input.id);
      if (!current) return { outcome: 'not_found' as const };
      if (current.status !== 'pending') {
        return { outcome: 'already_decided' as const, card: current };
      }
      current.status = input.decision === 'approve' ? 'approved' : 'rejected';
      current.comment = input.comment;
      current.decidedBy = input.decidedBy;
      current.decidedAt = now.toISOString();
      current.resolution = input.resolution ?? 'founder';
      return { outcome: 'decided' as const, card: current };
    },
  };
});

const {
  findPendingCustomerVoiceReplyCard,
  reviseCustomerVoiceReplySummerCard,
} = await import('./summer-card-filing.server');

const ID = '11111111-2222-4333-8444-555555555555';
const ORIGINAL = 'Hi, thanks for writing in.\n\nTim';
const EDITED = 'Hi, fair point. I can jump on a call.\n\nTim';
const RECIPIENT = 'fan@example.com';
const NOW = new Date('2026-10-31T16:02:00.000Z');

function sha(text: string) {
  return createHash('sha256').update(text).digest('hex');
}

function seedPending(text: string) {
  const idempotencyKey = customerVoiceReplyApprovalKey(ID, sha(text));
  const id = summerCardId(idempotencyKey);
  hoisted.cards.set(id, {
    id,
    idempotencyKey,
    payloadDigest: 'seed',
    kind: 'outbound',
    product: 'jov',
    title: 'Send this reply to the customer?',
    body: text,
    recommendation: 'Send this exact reply to the original sender.',
    defaultIfSilent: 'Keep the draft unsent.',
    recipient: RECIPIENT,
    status: 'pending',
    comment: null,
    decidedBy: null,
    createdAt: NOW.toISOString(),
    decidedAt: null,
    decideBy: NOW.toISOString(),
    defaultDecision: 'reject',
    resolution: null,
    feedback: [],
    feedbackAt: null,
    amountUsd: null,
    preflightReceiptId: null,
    evidence: [],
  });
  return id;
}

describe('customer voice reply revise against the Summer card store', () => {
  beforeEach(() => {
    hoisted.cards.clear();
    hoisted.row = {
      id: ID,
      context: {
        customerVoice: {
          replyTo: RECIPIENT,
          replySubject: 'Question',
          stages: { received: '2026-10-31T16:00:00.000Z' },
        },
      },
    };
  });

  it('keeps a pending card after A→B→A instead of replaying the rejected original', async () => {
    const originalId = seedPending(ORIGINAL);
    await expect(
      reviseCustomerVoiceReplySummerCard(originalId, EDITED, NOW)
    ).resolves.toEqual({ status: 'revised', httpStatus: 200 });

    const editedPending = await findPendingCustomerVoiceReplyCard(ID);
    expect(editedPending).toMatchObject({
      body: EDITED,
      status: 'pending',
      idempotencyKey: customerVoiceReplyApprovalKey(ID, sha(EDITED)),
    });
    expect(hoisted.cards.get(originalId)?.status).toBe('rejected');

    await expect(
      reviseCustomerVoiceReplySummerCard(editedPending!.id, ORIGINAL, NOW)
    ).resolves.toEqual({ status: 'revised', httpStatus: 200 });

    const reverted = await findPendingCustomerVoiceReplyCard(ID);
    expect(reverted).toMatchObject({
      body: ORIGINAL,
      status: 'pending',
      idempotencyKey: customerVoiceReplyApprovalKey(ID, sha(ORIGINAL), 1),
    });
    expect(reverted?.id).not.toBe(originalId);
    expect(hoisted.cards.get(originalId)?.status).toBe('rejected');
    expect(hoisted.cards.get(editedPending!.id)?.status).toBe('rejected');
  });

  it('recovers a pending replacement after the original was already rejected', async () => {
    const originalId = seedPending(ORIGINAL);
    await expect(
      reviseCustomerVoiceReplySummerCard(originalId, EDITED, NOW)
    ).resolves.toEqual({ status: 'revised', httpStatus: 200 });
    const editedPending = await findPendingCustomerVoiceReplyCard(ID);
    expect(editedPending?.status).toBe('pending');

    hoisted.cards.delete(editedPending!.id);
    expect(hoisted.cards.get(originalId)?.status).toBe('rejected');
    expect(hoisted.cards.get(originalId)?.decidedBy).toBe(
      'system:customer-voice-draft-revise'
    );

    await expect(
      reviseCustomerVoiceReplySummerCard(originalId, EDITED, NOW)
    ).resolves.toEqual({ status: 'revised', httpStatus: 200 });
    expect(await findPendingCustomerVoiceReplyCard(ID)).toMatchObject({
      body: EDITED,
      status: 'pending',
    });
  });
});

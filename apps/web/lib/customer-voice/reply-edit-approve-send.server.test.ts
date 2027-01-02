// @vitest-environment node

import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { customerVoiceReplyApprovalKey } from '@/lib/customer-voice/approval-key';

const hoisted = vi.hoisted(() => ({
  row: null as null | { id: string; context: Record<string, unknown> },
  getCard: vi.fn(),
  decide: vi.fn(),
  submit: vi.fn(),
  approval: null as null | Record<string, unknown>,
  send: vi.fn(),
  consume: vi.fn(),
  stages: [] as string[],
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
vi.mock('@/lib/email/gateway', () => ({ sendStreamEmail: hoisted.send }));
vi.mock('@/lib/ovie/mcp/postgres-backend', () => ({
  postgresRecordBackend: () => ({ setIfAbsent: hoisted.consume }),
}));
vi.mock('@/lib/ovie/summer-cards.server', async importOriginal => {
  const actual =
    await importOriginal<typeof import('@/lib/ovie/summer-cards.server')>();
  return {
    ...actual,
    getSummerCard: hoisted.getCard,
    listSummerCards: vi.fn(async () => []),
    submitSummerCard: hoisted.submit,
    decideSummerCard: hoisted.decide,
    getSummerCardApprovalEvidence: vi.fn(async (id: string) => {
      if (!hoisted.approval || hoisted.approval.id !== id) return null;
      return hoisted.approval;
    }),
  };
});
vi.mock('./record.server', () => ({
  recordCustomerVoiceStage: vi.fn(async (_id: string, stage: string) => {
    hoisted.stages.push(stage);
  }),
}));

const { reviseCustomerVoiceReplySummerCard } = await import(
  '@/lib/ovie/summer-card-filing.server'
);
const { prepareCustomerReply, sendApprovedCustomerReply } = await import(
  './reply.server'
);

const ID = '11111111-2222-4333-8444-555555555555';
const ORIGINAL = 'Hi,\n\nFair point. Want a quick call?\n\nTim';
const EDITED = 'Hi,\n\nUpdated wording before approve.\n\nTim';
const RECIPIENT = 'canary+customer-voice@jov.ie';
const APPROVED_AT = '2026-10-31T16:01:00.000Z';
const EXPIRES_AT = '2026-11-01T16:00:00.000Z';
const NOW = new Date('2026-10-31T16:02:00.000Z');
const cardId = (key: string) =>
  `sc_${createHash('sha256')
    .update(`summer-card:${key}`)
    .digest('hex')
    .slice(0, 32)}`;

const voice = () => ({
  customerVoice: {
    channel: 'email',
    replyTo: RECIPIENT,
    replySubject: 'Question',
    inReplyTo: '<m1@mail>',
    stages: { received: '2026-10-31T16:00:00.000Z' },
    test: true,
  },
});

describe('customer voice reply edit → approve → send', () => {
  beforeEach(() => {
    hoisted.row = { id: ID, context: voice() };
    hoisted.stages = [];
    hoisted.approval = null;
    hoisted.getCard.mockReset();
    hoisted.decide.mockReset();
    hoisted.submit.mockReset();
    hoisted.send.mockReset().mockResolvedValue({ status: 'sent' });
    hoisted.consume.mockReset().mockResolvedValue(true);
    hoisted.decide.mockResolvedValue({
      outcome: 'decided',
      card: { id: 'sc_old' },
    });
    hoisted.submit.mockResolvedValue({
      outcome: 'created',
      card: { id: 'sc_new' },
    });
  });

  it('consumes approval for the edited draft body after founder approve', async () => {
    const originalKey = customerVoiceReplyApprovalKey(
      ID,
      createHash('sha256').update(ORIGINAL).digest('hex')
    );
    const editedKey = customerVoiceReplyApprovalKey(
      ID,
      createHash('sha256').update(EDITED).digest('hex')
    );
    const pendingId = cardId(originalKey);
    const pending = {
      id: pendingId,
      idempotencyKey: originalKey,
      kind: 'outbound',
      product: 'jov',
      body: ORIGINAL,
      recipient: RECIPIENT,
      status: 'pending',
    };
    hoisted.getCard.mockImplementation(async (id: string) =>
      id === pendingId ? pending : null
    );
    const { listSummerCards } = await import('@/lib/ovie/summer-cards.server');
    vi.mocked(listSummerCards).mockResolvedValueOnce([pending as never]);

    await expect(
      reviseCustomerVoiceReplySummerCard(pendingId, EDITED, NOW)
    ).resolves.toEqual({ status: 'revised', httpStatus: 200 });
    expect(hoisted.submit).toHaveBeenCalledWith(
      expect.objectContaining({ idempotencyKey: editedKey, body: EDITED }),
      NOW
    );

    hoisted.approval = {
      id: cardId(editedKey),
      idempotencyKey: editedKey,
      kind: 'outbound',
      product: 'jov',
      body: EDITED,
      recipient: RECIPIENT,
      status: 'approved',
      decidedAt: APPROVED_AT,
      decideBy: EXPIRES_AT,
      decidedBy: 'tim@jov.ie',
      resolution: 'founder',
    };

    await expect(prepareCustomerReply(ID, EDITED, NOW)).resolves.toEqual({
      status: 'approved',
      approvalKey: editedKey,
      approvedAt: APPROVED_AT,
      httpStatus: 200,
    });

    const editedSha = createHash('sha256').update(EDITED).digest('hex');
    const sent = await sendApprovedCustomerReply(
      ID,
      {
        text: EDITED,
        draftSha256: editedSha,
        approvedAt: APPROVED_AT,
        approvalKey: editedKey,
      },
      NOW
    );
    expect(sent.status).toBe('sent');
    expect(hoisted.send).toHaveBeenCalledWith(
      expect.objectContaining({ text: EDITED, to: RECIPIENT })
    );
  });

  it('sends a reverted original draft filed under a new revision key', async () => {
    const originalSha = createHash('sha256').update(ORIGINAL).digest('hex');
    const revertedKey = customerVoiceReplyApprovalKey(ID, originalSha, 1);
    hoisted.approval = {
      id: cardId(revertedKey),
      idempotencyKey: revertedKey,
      kind: 'outbound',
      product: 'jov',
      body: ORIGINAL,
      recipient: RECIPIENT,
      status: 'approved',
      decidedAt: APPROVED_AT,
      decideBy: EXPIRES_AT,
      decidedBy: 'tim@jov.ie',
      resolution: 'founder',
    };

    const sent = await sendApprovedCustomerReply(
      ID,
      {
        text: ORIGINAL,
        draftSha256: originalSha,
        approvedAt: APPROVED_AT,
        approvalKey: revertedKey,
      },
      NOW
    );
    expect(sent.status).toBe('sent');
    expect(hoisted.send).toHaveBeenCalledWith(
      expect.objectContaining({ text: ORIGINAL, to: RECIPIENT })
    );
  });
});

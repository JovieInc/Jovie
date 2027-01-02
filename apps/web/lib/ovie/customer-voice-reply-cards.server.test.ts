// @vitest-environment node

import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { customerVoiceReplyApprovalKey } from '@/lib/customer-voice/approval-key';

const hoisted = vi.hoisted(() => ({
  row: null as null | { id: string; context: Record<string, unknown> },
  list: vi.fn(),
  getCard: vi.fn(),
  submit: vi.fn(),
  decide: vi.fn(),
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
    listSummerCards: hoisted.list,
    getSummerCard: hoisted.getCard,
    getSummerCardApprovalEvidence: async (id: string) => {
      const card = await hoisted.getCard(id);
      if (!card) return null;
      return {
        id: card.id,
        idempotencyKey: card.idempotencyKey,
        kind: card.kind,
        product: card.product,
        body: card.body,
        recipient: card.recipient,
        status: card.status,
        decidedAt: null,
        decideBy: '2026-11-01T00:00:00.000Z',
        decidedBy: (card as { decidedBy?: string | null }).decidedBy ?? null,
        resolution: null,
      };
    },
    submitSummerCard: hoisted.submit,
    decideSummerCard: hoisted.decide,
  };
});

const ID = '11111111-2222-4333-8444-555555555555';
const TEXT = 'Hi, thanks for writing in.\n\nTim';
const SHA = createHash('sha256').update(TEXT).digest('hex');
const KEY = customerVoiceReplyApprovalKey(ID, SHA);
const CARD_ID = 'sc_reply';

const voice = (replyTo = 'fan@example.com') => ({
  customerVoice: {
    replyTo,
    replySubject: 'Question',
    stages: { received: '2026-10-31T16:00:00.000Z' },
  },
});

const pendingCard = (body = TEXT) => ({
  id: CARD_ID,
  idempotencyKey: KEY,
  kind: 'outbound' as const,
  product: 'jov' as const,
  body,
  recipient: 'fan@example.com',
  status: 'pending' as const,
});

const {
  findPendingCustomerVoiceReplyCard,
  reviseCustomerVoiceReplySummerCard,
} = await import('./summer-card-filing.server');

describe('customer voice reply Summer cards', () => {
  beforeEach(() => {
    hoisted.row = { id: ID, context: voice() };
    hoisted.list.mockReset();
    hoisted.list.mockResolvedValue([]);
    hoisted.getCard.mockReset();
    hoisted.submit.mockReset();
    hoisted.decide.mockReset();
    hoisted.decide.mockResolvedValue({
      outcome: 'decided',
      card: { id: CARD_ID },
    });
  });

  it('finds the pending outbound card for one feedback item', async () => {
    hoisted.list.mockResolvedValue([
      pendingCard(),
      {
        ...pendingCard(),
        id: 'sc_other',
        idempotencyKey: customerVoiceReplyApprovalKey(
          '22222222-2222-4333-8444-555555555555',
          SHA
        ),
      },
    ]);
    await expect(findPendingCustomerVoiceReplyCard(ID)).resolves.toMatchObject({
      id: CARD_ID,
    });
  });

  it('rejects bodies shorter than two characters before reading Summer', async () => {
    await expect(
      reviseCustomerVoiceReplySummerCard(CARD_ID, 'x')
    ).resolves.toMatchObject({
      status: 'refused',
      code: 'invalid_body',
      httpStatus: 422,
    });
    expect(hoisted.getCard).not.toHaveBeenCalled();
  });

  it('returns revised without filing when the body is unchanged', async () => {
    hoisted.getCard.mockImplementation(async (id: string) =>
      id === CARD_ID ? pendingCard() : null
    );
    await expect(
      reviseCustomerVoiceReplySummerCard(CARD_ID, TEXT)
    ).resolves.toEqual({ status: 'revised', httpStatus: 200 });
  });

  it('refuses missing or non-editable cards', async () => {
    hoisted.getCard.mockResolvedValue(null);
    await expect(
      reviseCustomerVoiceReplySummerCard(CARD_ID, TEXT)
    ).resolves.toMatchObject({ code: 'not_found', httpStatus: 404 });

    hoisted.getCard.mockResolvedValue({ ...pendingCard(), kind: 'decision' });
    await expect(
      reviseCustomerVoiceReplySummerCard(CARD_ID, TEXT)
    ).resolves.toMatchObject({ code: 'not_editable', httpStatus: 409 });
  });

  it('refuses after the customer reply was already sent', async () => {
    hoisted.getCard.mockImplementation(async (id: string) =>
      id === CARD_ID ? pendingCard() : null
    );
    hoisted.row = {
      id: ID,
      context: {
        customerVoice: {
          ...voice().customerVoice,
          stages: { sent: '2026-10-31T16:02:00.000Z' },
        },
      },
    };
    await expect(
      reviseCustomerVoiceReplySummerCard(CARD_ID, TEXT)
    ).resolves.toMatchObject({ code: 'already_sent', httpStatus: 409 });
  });

  it('supersedes the old card and files a new approval key for a changed draft', async () => {
    const edited = 'Hi, fair point. I can jump on a call.\n\nTim';
    const editedKey = customerVoiceReplyApprovalKey(
      ID,
      createHash('sha256').update(edited).digest('hex')
    );
    hoisted.getCard.mockImplementation(async (id: string) =>
      id === CARD_ID ? pendingCard() : null
    );
    hoisted.list.mockResolvedValue([pendingCard()]);
    hoisted.submit.mockResolvedValue({
      outcome: 'created',
      card: { id: 'sc_next' },
    });
    await expect(
      reviseCustomerVoiceReplySummerCard(CARD_ID, edited)
    ).resolves.toEqual({ status: 'revised', httpStatus: 200 });
    expect(hoisted.submit.mock.invocationCallOrder[0]).toBeLessThan(
      hoisted.decide.mock.invocationCallOrder[0]!
    );
    expect(hoisted.decide).toHaveBeenCalledWith(
      expect.objectContaining({
        id: CARD_ID,
        decision: 'reject',
        resolution: 'default',
      }),
      expect.any(Date)
    );
    expect(hoisted.submit).toHaveBeenCalledWith(
      expect.objectContaining({
        body: edited,
        idempotencyKey: editedKey,
      }),
      expect.any(Date)
    );
  });

  it('leaves the pending card when filing throws', async () => {
    const edited = 'Hi, fair point. I can jump on a call.\n\nTim';
    hoisted.getCard.mockImplementation(async (id: string) =>
      id === CARD_ID ? pendingCard() : null
    );
    hoisted.list.mockResolvedValue([pendingCard()]);
    hoisted.submit.mockRejectedValue(new Error('insert failed'));
    await expect(
      reviseCustomerVoiceReplySummerCard(CARD_ID, edited)
    ).rejects.toThrow('insert failed');
    expect(hoisted.decide).not.toHaveBeenCalled();
  });

  it('files a replacement after a prior revise already closed the card', async () => {
    const edited = 'Hi, fair point. I can jump on a call.\n\nTim';
    const editedKey = customerVoiceReplyApprovalKey(
      ID,
      createHash('sha256').update(edited).digest('hex')
    );
    hoisted.getCard.mockImplementation(async (id: string) =>
      id === CARD_ID
        ? {
            ...pendingCard(),
            status: 'rejected',
            decidedBy: 'system:customer-voice-draft-revise',
          }
        : null
    );
    hoisted.list.mockResolvedValue([]);
    hoisted.submit.mockResolvedValue({
      outcome: 'created',
      card: { id: 'sc_next' },
    });
    await expect(
      reviseCustomerVoiceReplySummerCard(CARD_ID, edited)
    ).resolves.toEqual({ status: 'revised', httpStatus: 200 });
    expect(hoisted.submit).toHaveBeenCalledWith(
      expect.objectContaining({ idempotencyKey: editedKey, body: edited }),
      expect.any(Date)
    );
    expect(hoisted.decide).not.toHaveBeenCalled();
  });

  it('closes leftover pending cards when the replacement is already filed', async () => {
    const edited = 'Hi, fair point. I can jump on a call.\n\nTim';
    const next = { ...pendingCard(), id: 'sc_next', body: edited };
    hoisted.getCard.mockImplementation(async (id: string) =>
      id === CARD_ID ? pendingCard() : null
    );
    hoisted.list.mockResolvedValue([pendingCard(), next]);
    await expect(
      reviseCustomerVoiceReplySummerCard(CARD_ID, edited)
    ).resolves.toEqual({ status: 'revised', httpStatus: 200 });
    expect(hoisted.submit).not.toHaveBeenCalled();
    expect(hoisted.decide).toHaveBeenCalledWith(
      expect.objectContaining({ id: CARD_ID, decision: 'reject' }),
      expect.any(Date)
    );
  });

  it('refuses replayed filings so a rejected original key is never success', async () => {
    const edited = 'Hi, fair point. I can jump on a call.\n\nTim';
    hoisted.getCard.mockImplementation(async (id: string) =>
      id === CARD_ID ? pendingCard() : null
    );
    hoisted.submit.mockResolvedValue({
      outcome: 'replayed',
      card: pendingCard(),
    });
    await expect(
      reviseCustomerVoiceReplySummerCard(CARD_ID, edited)
    ).resolves.toMatchObject({
      status: 'refused',
      code: 'busy_retry',
      httpStatus: 409,
    });
  });

  it('refuses when the stored recipient no longer matches feedback', async () => {
    hoisted.getCard.mockImplementation(async (id: string) =>
      id === CARD_ID ? pendingCard() : null
    );
    hoisted.row = { id: ID, context: voice('other@example.com') };
    await expect(
      reviseCustomerVoiceReplySummerCard(CARD_ID, TEXT)
    ).resolves.toMatchObject({
      status: 'refused',
      code: 'approval_invalid',
      httpStatus: 403,
    });
  });
});

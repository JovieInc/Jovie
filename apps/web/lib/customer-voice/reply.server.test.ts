import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const state = vi.hoisted(() => ({
  row: null as null | { id: string; context: Record<string, unknown> },
  approval: null as null | Record<string, unknown>,
  stages: [] as string[],
  consume: vi.fn(),
  submit: vi.fn(),
  send: vi.fn(),
  pendingCards: [] as Record<string, unknown>[],
  cardsById: {} as Record<string, Record<string, unknown>>,
}));

vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({ limit: async () => (state.row ? [state.row] : []) }),
      }),
    }),
  },
}));
vi.mock('@/lib/email/gateway', () => ({ sendStreamEmail: state.send }));
vi.mock('@/lib/ovie/mcp/postgres-backend', () => ({
  postgresRecordBackend: () => ({ setIfAbsent: state.consume }),
}));
vi.mock('@/lib/ovie/summer-card-filing.server', () => ({
  fileSummerCard: state.submit,
  getSummerCardApprovalEvidence: vi.fn(async () => state.approval),
  unusedCustomerVoiceReplyApprovalKey: vi.fn(
    async (id: string, sha: string) => `customer-voice-reply-${id}-${sha}`
  ),
  findPendingCustomerVoiceReplyCard: vi.fn(
    async () => state.pendingCards[0] ?? null
  ),
  reviseCustomerVoiceReplySummerCard: vi.fn(async (_cardId, text, now) => {
    const draftSha256 = createHash('sha256').update(text).digest('hex');
    const idempotencyKey = customerVoiceReplyApprovalKey(ID, draftSha256);
    await state.submit(
      expect.objectContaining({
        body: text,
        idempotencyKey,
      }),
      now
    );
    return { status: 'revised', httpStatus: 200 };
  }),
}));
vi.mock('./record.server', () => ({
  recordCustomerVoiceStage: vi.fn(async (_id: string, stage: string) => {
    state.stages.push(stage);
  }),
}));

const {
  customerVoiceReplyApprovalKey,
  prepareCustomerReply,
  sendApprovedCustomerReply,
} = await import('./reply.server');

const ID = '11111111-2222-4333-8444-555555555555';
const TEXT = 'Hi,\n\nFair point. Want a quick call?\n\nTim';
const APPROVED_AT = '2026-10-31T16:01:00.000Z';
const EXPIRES_AT = '2026-11-01T16:00:00.000Z';
const NOW = new Date('2026-10-31T16:02:00.000Z');
const SHA = createHash('sha256').update(TEXT).digest('hex');
const APPROVAL_KEY = customerVoiceReplyApprovalKey(ID, SHA);
const cardId = (key: string) =>
  `sc_${createHash('sha256')
    .update(`summer-card:${key}`)
    .digest('hex')
    .slice(0, 32)}`;
const input = (
  overrides: Partial<{
    text: string;
    draftSha256: string;
    approvedAt: string;
    approvalKey: string;
  }> = {}
) => ({
  text: TEXT,
  draftSha256: SHA,
  approvedAt: APPROVED_AT,
  approvalKey: APPROVAL_KEY,
  ...overrides,
});
const approval = (overrides: Record<string, unknown> = {}) => ({
  id: cardId(APPROVAL_KEY),
  idempotencyKey: APPROVAL_KEY,
  kind: 'outbound',
  product: 'jov',
  body: TEXT,
  recipient: 'canary+customer-voice@jov.ie',
  status: 'approved',
  decidedAt: APPROVED_AT,
  decideBy: EXPIRES_AT,
  decidedBy: 'tim@jov.ie',
  resolution: 'founder',
  ...overrides,
});
const voice = (over: Record<string, unknown> = {}) => ({
  customerVoice: {
    channel: 'email',
    replyTo: 'canary+customer-voice@jov.ie',
    replySubject: 'Question',
    inReplyTo: '<m1@mail>',
    urgent: false,
    urgentReasons: [],
    test: true,
    stages: { received: '2026-10-31T16:00:00.000Z' },
    ...over,
  },
});

describe('sendApprovedCustomerReply', () => {
  beforeEach(() => {
    state.row = { id: ID, context: voice() };
    state.approval = approval();
    state.stages = [];
    state.pendingCards = [];
    state.cardsById = {};
    state.submit.mockReset().mockResolvedValue({ outcome: 'created' });
    state.consume.mockReset().mockResolvedValue(true);
    state.send.mockReset().mockResolvedValue({ status: 'sent' });
  });

  it('keeps approval_required when the pending card already matches the draft', async () => {
    state.approval = null;
    state.pendingCards = [
      {
        id: cardId(APPROVAL_KEY),
        idempotencyKey: APPROVAL_KEY,
        kind: 'outbound',
        product: 'jov',
        body: TEXT,
        recipient: 'canary+customer-voice@jov.ie',
        status: 'pending',
      },
    ];
    await expect(prepareCustomerReply(ID, TEXT, NOW)).resolves.toEqual({
      status: 'approval_required',
      httpStatus: 202,
    });
    expect(state.submit).not.toHaveBeenCalled();
  });

  it('revises an existing pending card when Summer prepares a changed draft', async () => {
    state.approval = null;
    const edited = 'Hi,\n\nUpdated wording before approve.\n\nTim';
    const pendingId = cardId(APPROVAL_KEY);
    state.pendingCards = [
      {
        id: pendingId,
        idempotencyKey: APPROVAL_KEY,
        kind: 'outbound',
        product: 'jov',
        body: TEXT,
        recipient: 'canary+customer-voice@jov.ie',
        status: 'pending',
      },
    ];
    state.cardsById[pendingId] = state.pendingCards[0]!;
    state.submit.mockResolvedValue({ outcome: 'revised' });
    await expect(prepareCustomerReply(ID, edited, NOW)).resolves.toEqual({
      status: 'approval_required',
      httpStatus: 202,
    });
    const editedKey = customerVoiceReplyApprovalKey(
      ID,
      createHash('sha256').update(edited).digest('hex')
    );
    expect(state.submit).toHaveBeenCalledWith(
      expect.objectContaining({ body: edited, idempotencyKey: editedKey }),
      NOW
    );
  });

  it('records a pending Ovie card for the original recipient without sending', async () => {
    state.approval = null;
    await expect(prepareCustomerReply(ID, TEXT, NOW)).resolves.toEqual({
      status: 'approval_required',
      httpStatus: 202,
    });
    expect(state.submit).toHaveBeenCalledWith(
      expect.objectContaining({
        recipient: 'canary+customer-voice@jov.ie',
        idempotencyKey: APPROVAL_KEY,
        body: TEXT,
        kind: 'outbound',
      }),
      NOW
    );
    expect(state.consume).not.toHaveBeenCalled();
    expect(state.send).not.toHaveBeenCalled();
  });

  it('returns exact approval evidence without sending', async () => {
    await expect(prepareCustomerReply(ID, TEXT, NOW)).resolves.toMatchObject({
      status: 'approved',
      approvalKey: APPROVAL_KEY,
      approvedAt: APPROVED_AT,
    });
    expect(state.submit).not.toHaveBeenCalled();
    expect(state.send).not.toHaveBeenCalled();
  });

  it('sends the approved text to the original sender only, threaded, once', async () => {
    const result = await sendApprovedCustomerReply(ID, input(), NOW);
    expect(result.status).toBe('sent');
    expect(state.consume).toHaveBeenCalledWith(
      `customer-voice-reply-approval:${cardId(APPROVAL_KEY)}`,
      expect.objectContaining({
        approvalId: cardId(APPROVAL_KEY),
        feedbackItemId: ID,
        draftSha256: SHA,
      }),
      86_280
    );
    expect(state.send).toHaveBeenCalledTimes(1);
    expect(state.send.mock.calls[0]![0]).toMatchObject({
      stream: 'founder',
      purpose: 'customer-voice-reply',
      to: 'canary+customer-voice@jov.ie',
      subject: 'Re: Question',
      text: TEXT,
      consent: { basis: 'existing-relationship' },
      idempotencyKey: `customer-voice-reply:${ID}`,
      headers: { 'In-Reply-To': '<m1@mail>' },
    });
    expect(state.stages).toEqual(['approved', 'sent']);
  });

  it('sends a reply signed by the AI as Chloe, never from the founder address', async () => {
    const text =
      'Hi,\n\nFair point.\n\nChloe (Virtual)\nSupport Agent @ Jovie, not a person';
    const draftSha256 = createHash('sha256').update(text).digest('hex');
    const approvalKey = customerVoiceReplyApprovalKey(ID, draftSha256);
    state.approval = approval({
      id: cardId(approvalKey),
      idempotencyKey: approvalKey,
      body: text,
    });
    const result = await sendApprovedCustomerReply(
      ID,
      input({ text, draftSha256, approvalKey }),
      NOW
    );
    expect(result.status).toBe('sent');
    const request = state.send.mock.calls[0]![0];
    expect(request).toMatchObject({
      stream: 'transactional',
      fromName: 'Chloe at Jovie',
      consent: { basis: 'inbound-reply' },
      text,
    });

    // The real gateway accepts it, and Tim's name is nowhere in the sender.
    const { prepareStreamEmail } = await vi.importActual<
      typeof import('@/lib/email/gateway/policy')
    >('@/lib/email/gateway/policy');
    const { canDeliverToFan } = await vi.importActual<
      typeof import('@/lib/email/gateway/fan-consent')
    >('@/lib/email/gateway/fan-consent');
    const decision = prepareStreamEmail(
      request,
      {},
      { mailingAddress: null, entityName: 'Jovie' }
    );
    expect(decision).toMatchObject({
      ok: true,
      email: {
        from: 'Chloe at Jovie <notifications@send.jov.ie>',
        replyTo: 'tim@jov.ie',
      },
    });
    await expect(canDeliverToFan(request, undefined)).resolves.toBe(true);
  });

  it('refuses text that differs from the approved draft', async () => {
    const result = await sendApprovedCustomerReply(
      ID,
      input({ text: `${TEXT} PS` }),
      NOW
    );
    expect(result).toMatchObject({ status: 'refused', code: 'draft_mismatch' });
    expect(state.send).not.toHaveBeenCalled();
  });

  it('refuses caller-hashed text without an exact stored approval', async () => {
    const text = `${TEXT} PS`;
    const draftSha256 = createHash('sha256').update(text).digest('hex');
    const approvalKey = customerVoiceReplyApprovalKey(ID, draftSha256);
    const result = await sendApprovedCustomerReply(
      ID,
      input({ text, draftSha256, approvalKey }),
      NOW
    );
    expect(result).toMatchObject({
      status: 'refused',
      code: 'approval_invalid',
    });
    expect(state.consume).not.toHaveBeenCalled();
    expect(state.send).not.toHaveBeenCalled();
  });

  it('refuses missing, mismatched, or Summer-relayed approvals', async () => {
    state.approval = null;
    expect(await sendApprovedCustomerReply(ID, input(), NOW)).toMatchObject({
      code: 'approval_invalid',
    });
    state.approval = approval({
      recipient: 'other@example.com',
    });
    expect(await sendApprovedCustomerReply(ID, input(), NOW)).toMatchObject({
      code: 'approval_invalid',
    });
    state.approval = approval({ decidedBy: 'founder:imessage' });
    expect(await sendApprovedCustomerReply(ID, input(), NOW)).toMatchObject({
      code: 'approval_invalid',
    });
    expect(state.consume).not.toHaveBeenCalled();
    expect(state.send).not.toHaveBeenCalled();
  });

  it('refuses expired and atomically reused approvals', async () => {
    state.approval = approval({ decideBy: NOW.toISOString() });
    expect(await sendApprovedCustomerReply(ID, input(), NOW)).toMatchObject({
      code: 'approval_expired',
    });
    state.approval = approval();
    state.consume.mockResolvedValue(false);
    expect(await sendApprovedCustomerReply(ID, input(), NOW)).toMatchObject({
      code: 'approval_consumed',
    });
    expect(state.send).not.toHaveBeenCalled();
  });

  it('refuses a second send, a missing address, and non customer-voice rows', async () => {
    state.row = {
      id: ID,
      context: voice({ stages: { sent: '2026-10-31T16:02:00.000Z' } }),
    };
    expect(await sendApprovedCustomerReply(ID, input(), NOW)).toMatchObject({
      code: 'already_sent',
      httpStatus: 409,
    });
    state.row = { id: ID, context: voice({ replyTo: null }) };
    expect(await sendApprovedCustomerReply(ID, input(), NOW)).toMatchObject({
      code: 'no_reply_address',
    });
    state.row = { id: ID, context: {} };
    expect(await sendApprovedCustomerReply(ID, input(), NOW)).toMatchObject({
      code: 'not_customer_voice',
    });
    state.row = null;
    expect(await sendApprovedCustomerReply(ID, input(), NOW)).toMatchObject({
      code: 'not_found',
      httpStatus: 404,
    });
    expect(state.send).not.toHaveBeenCalled();
  });

  it('does not record sent when the gateway skips or fails', async () => {
    state.send.mockResolvedValue({ status: 'skipped', code: 'stream-paused' });
    expect(await sendApprovedCustomerReply(ID, input(), NOW)).toMatchObject({
      code: 'send_failed',
    });
    expect(state.stages).toEqual(['approved']);
  });
});

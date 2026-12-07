import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  insertReturning: vi.fn(),
  insertValues: vi.fn(),
  updateReturning: vi.fn(),
  updateSet: vi.fn(),
  selectLimit: vi.fn(),
  selectOrderBy: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({
  db: {
    insert: () => ({
      values: (values: unknown) => {
        hoisted.insertValues(values);
        return {
          onConflictDoNothing: () => ({ returning: hoisted.insertReturning }),
        };
      },
    }),
    update: () => ({
      set: (values: unknown) => {
        hoisted.updateSet(values);
        return { where: () => ({ returning: hoisted.updateReturning }) };
      },
    }),
    select: () => ({
      from: () => ({
        where: () => ({
          limit: hoisted.selectLimit,
          orderBy: hoisted.selectOrderBy,
        }),
      }),
    }),
  },
}));

const { summerCardInputSchema } = await import('./summer-cards');
const { summerCardId, summerCardPayloadDigest } = await import(
  './summer-card-digest'
);
const {
  decideSummerCard,
  getSummerCardApprovalEvidence,
  listSummerCards,
  submitSummerCard,
  supersedeSummerCard,
} = await import('./summer-cards.server');

const NOW = new Date('2026-09-26T10:00:00.000Z');

const input = summerCardInputSchema.parse({
  idempotencyKey: 'spend-2026-09-26',
  kind: 'spend',
  product: 'company',
  title: 'Renew domain',
  body: 'Renew jov.ie for one year.',
  recommendation: 'Approve',
  amountUsd: 12.5,
  preflightReceiptId: 'spf_0123456789abcdef0123456789abcdef',
});

function stored(overrides: Record<string, unknown> = {}) {
  return {
    id: summerCardId(input.idempotencyKey),
    idempotencyKey: input.idempotencyKey,
    payloadDigest: summerCardPayloadDigest(input),
    kind: 'spend',
    product: 'company',
    title: input.title,
    body: input.body,
    recommendation: input.recommendation,
    defaultIfSilent: null,
    recipient: null,
    amountUsd: 12.5,
    preflightReceiptId: input.preflightReceiptId,
    evidence: [],
    status: 'pending',
    comment: null,
    decidedBy: null,
    createdAt: NOW.toISOString(),
    decidedAt: null,
    ...overrides,
  };
}

describe('summer card store', () => {
  beforeEach(() => vi.clearAllMocks());

  it('persists a buyer answer and its screenshot together, including the original note', async () => {
    const buyerScreenshot = {
      screenId: 'landing/homepage',
      screenName: 'Homepage',
      capturedAt: NOW.toISOString(),
      runId: 'production-run',
      surfaceId: 'homepage',
    };
    hoisted.selectLimit.mockResolvedValueOnce([
      {
        value: stored({
          kind: 'taste',
          buyerScreenshot,
          defaultDecision: 'none',
        }),
      },
    ]);
    hoisted.updateReturning.mockResolvedValueOnce([{ key: 'buyer-card' }]);
    const note = '  Show the price.\n';
    await expect(
      decideSummerCard(
        {
          id: summerCardId(input.idempotencyKey),
          decision: 'reject',
          comment: note,
          decidedBy: 'founder',
        },
        NOW
      )
    ).resolves.toMatchObject({
      outcome: 'decided',
      card: {
        status: 'rejected',
        buyerScreenshot,
        comment: note,
        decidedAt: NOW.toISOString(),
      },
    });
    expect(hoisted.updateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        value: expect.objectContaining({
          status: 'rejected',
          buyerScreenshot,
          comment: note,
        }),
      })
    );
  });

  it('returns the full pending set when the caller omits the limit', async () => {
    const rows = Array.from({ length: 101 }, () => ({ value: stored() }));
    hoisted.selectOrderBy.mockReturnValue(
      Object.assign(Promise.resolve(rows), { limit: hoisted.selectLimit })
    );
    await expect(listSummerCards({ status: 'pending' })).resolves.toHaveLength(
      101
    );
    expect(hoisted.selectLimit).not.toHaveBeenCalled();
  });

  it('preserves the limit for callers that supply one', async () => {
    hoisted.selectOrderBy.mockReturnValue({ limit: hoisted.selectLimit });
    hoisted.selectLimit.mockResolvedValue([{ value: stored() }]);
    await expect(
      listSummerCards({ status: 'pending', limit: 1 })
    ).resolves.toHaveLength(1);
    expect(hoisted.selectLimit).toHaveBeenCalledWith(1);
  });

  it('derives a stable id from the idempotency key', () => {
    expect(summerCardId('spend-2026-09-26')).toMatch(/^sc_[0-9a-f]{32}$/u);
    expect(summerCardId('spend-2026-09-26')).toBe(
      summerCardId('spend-2026-09-26')
    );
    expect(summerCardId('spend-2026-09-27')).not.toBe(
      summerCardId('spend-2026-09-26')
    );
  });

  it('creates a pending card keyed by its id, without internal fields', async () => {
    hoisted.insertReturning.mockResolvedValue([{ key: 'k' }]);
    const result = await submitSummerCard(input, NOW);
    expect(result).toEqual({
      outcome: 'created',
      card: expect.not.objectContaining({ payloadDigest: expect.anything() }),
    });
    expect(result).toMatchObject({
      card: { amountUsd: 12.5, status: 'pending', decidedAt: null },
    });
    expect(hoisted.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        key: `summer-card:${summerCardId(input.idempotencyKey)}`,
      })
    );
  });

  it('replays filed facts when the stored digest matches', async () => {
    hoisted.insertReturning.mockResolvedValue([]);
    hoisted.selectLimit.mockResolvedValue([
      { value: stored({ facts: ['Recorded fact'] }) },
    ]);
    await expect(submitSummerCard(input, NOW)).resolves.toMatchObject({
      outcome: 'replayed',
      card: {
        id: summerCardId(input.idempotencyKey),
        facts: ['Recorded fact'],
      },
    });
  });

  it('conflicts when the same key carries a different payload', async () => {
    hoisted.insertReturning.mockResolvedValue([]);
    hoisted.selectLimit.mockResolvedValue([
      { value: stored({ payloadDigest: 'other' }) },
    ]);
    await expect(submitSummerCard(input, NOW)).resolves.toEqual({
      outcome: 'conflict',
    });
  });

  it('digests every payload field except the key', () => {
    const base = summerCardPayloadDigest(input);
    expect(
      summerCardPayloadDigest({ ...input, idempotencyKey: 'another-key' })
    ).toBe(base);
    expect(summerCardPayloadDigest({ ...input, amountUsd: 13 })).not.toBe(base);
    expect(summerCardPayloadDigest({ ...input, body: 'Other copy' })).not.toBe(
      base
    );
  });

  it('decides a pending card and records who decided', async () => {
    hoisted.selectLimit.mockResolvedValue([{ value: stored() }]);
    hoisted.updateReturning.mockResolvedValue([{ key: 'k' }]);
    const result = await decideSummerCard(
      {
        id: stored().id,
        decision: 'approve',
        comment: 'ok',
        decidedBy: 'founder@jov.ie',
      },
      new Date('2026-09-26T11:00:00.000Z')
    );
    expect(result).toMatchObject({
      outcome: 'decided',
      card: {
        status: 'approved',
        comment: 'ok',
        decidedAt: '2026-09-26T11:00:00.000Z',
      },
    });
    expect(hoisted.updateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        value: expect.objectContaining({ decidedBy: 'founder@jov.ie' }),
      })
    );
  });

  it('returns server-only approval evidence with the deciding principal', async () => {
    hoisted.selectLimit.mockResolvedValue([
      {
        value: stored({
          kind: 'outbound',
          product: 'jov',
          recipient: 'listener@example.com',
          status: 'approved',
          decidedAt: '2026-09-26T11:00:00.000Z',
          decidedBy: 'founder@jov.ie',
          decideBy: '2026-09-27T10:00:00.000Z',
          resolution: 'founder',
        }),
      },
    ]);
    await expect(
      getSummerCardApprovalEvidence(stored().id)
    ).resolves.toMatchObject({
      kind: 'outbound',
      product: 'jov',
      recipient: 'listener@example.com',
      status: 'approved',
      decidedAt: '2026-09-26T11:00:00.000Z',
      decidedBy: 'founder@jov.ie',
      decideBy: '2026-09-27T10:00:00.000Z',
      resolution: 'founder',
    });
  });

  it('supersedes a decision card whose premise is gone, recording the system and the reason', async () => {
    hoisted.selectLimit.mockResolvedValue([
      { value: stored({ kind: 'decision' }) },
    ]);
    hoisted.updateReturning.mockResolvedValue([{ key: 'k' }]);
    const result = await supersedeSummerCard(
      { id: stored().id, reason: 'no human holds exist' },
      new Date('2026-09-26T11:00:00.000Z')
    );
    expect(result).toMatchObject({
      outcome: 'superseded',
      card: { status: 'rejected', resolution: 'default' },
    });
    expect(hoisted.updateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        value: expect.objectContaining({
          decidedBy: 'premise-superseded',
          comment: expect.stringContaining('No action taken'),
        }),
      })
    );
  });

  it.each(['spend', 'outbound'])('never supersedes a %s card', async kind => {
    hoisted.updateSet.mockClear();
    hoisted.selectLimit.mockResolvedValue([{ value: stored({ kind }) }]);
    expect(
      await supersedeSummerCard({ id: stored().id, reason: 'premise gone now' })
    ).toEqual({ outcome: 'reserved', kind });
    expect(hoisted.updateSet).not.toHaveBeenCalled();
  });

  it('reports a missing card without attempting to supersede it', async () => {
    hoisted.selectLimit.mockResolvedValue([]);
    await expect(
      supersedeSummerCard({ id: stored().id, reason: 'premise gone now' })
    ).resolves.toEqual({ outcome: 'not_found' });
    expect(hoisted.updateSet).not.toHaveBeenCalled();
  });

  it.each(['decision', 'taste'])(
    'preserves %s cards that require an explicit founder decision',
    async kind => {
      hoisted.updateReturning.mockResolvedValue([{ key: 'k' }]);
      hoisted.selectLimit.mockResolvedValue([
        { value: stored({ kind, defaultDecision: 'none' }) },
      ]);
      await expect(
        supersedeSummerCard({ id: stored().id, reason: 'premise gone now' })
      ).resolves.toEqual({ outcome: 'reserved', kind });
      expect(hoisted.updateSet).not.toHaveBeenCalled();
    }
  );

  it('preserves a card already decided by the founder', async () => {
    hoisted.selectLimit.mockResolvedValue([
      { value: stored({ kind: 'decision', status: 'approved' }) },
    ]);
    await expect(
      supersedeSummerCard({ id: stored().id, reason: 'premise gone now' })
    ).resolves.toMatchObject({
      outcome: 'already_decided',
      card: { status: 'approved' },
    });
    expect(hoisted.updateSet).not.toHaveBeenCalled();
  });

  it('returns the founder decision that wins a supersede race', async () => {
    hoisted.selectLimit
      .mockResolvedValueOnce([{ value: stored({ kind: 'decision' }) }])
      .mockResolvedValueOnce([{ value: stored({ kind: 'decision' }) }])
      .mockResolvedValueOnce([
        { value: stored({ kind: 'decision', status: 'approved' }) },
      ]);
    hoisted.updateReturning.mockResolvedValue([]);
    await expect(
      supersedeSummerCard({ id: stored().id, reason: 'premise gone now' })
    ).resolves.toMatchObject({
      outcome: 'already_decided',
      card: { status: 'approved' },
    });
  });

  it('reports a card removed while its supersede decision is being recorded', async () => {
    hoisted.selectLimit
      .mockResolvedValueOnce([{ value: stored({ kind: 'decision' }) }])
      .mockResolvedValueOnce([]);
    await expect(
      supersedeSummerCard({ id: stored().id, reason: 'premise gone now' })
    ).resolves.toEqual({ outcome: 'not_found' });
    expect(hoisted.updateSet).not.toHaveBeenCalled();
  });

  it('never overwrites an already-decided card', async () => {
    hoisted.selectLimit.mockResolvedValue([
      { value: stored({ status: 'rejected' }) },
    ]);
    await expect(
      decideSummerCard({
        id: stored().id,
        decision: 'approve',
        comment: null,
        decidedBy: null,
      })
    ).resolves.toMatchObject({
      outcome: 'already_decided',
      card: { status: 'rejected' },
    });
    expect(hoisted.updateSet).not.toHaveBeenCalled();
  });

  it('reports the winner when a concurrent decision lands first', async () => {
    hoisted.selectLimit
      .mockResolvedValueOnce([{ value: stored() }])
      .mockResolvedValueOnce([{ value: stored({ status: 'rejected' }) }]);
    hoisted.updateReturning.mockResolvedValue([]);
    await expect(
      decideSummerCard({
        id: stored().id,
        decision: 'approve',
        comment: null,
        decidedBy: null,
      })
    ).resolves.toMatchObject({
      outcome: 'already_decided',
      card: { status: 'rejected' },
    });
  });

  it('reports a missing card', async () => {
    hoisted.selectLimit.mockResolvedValue([]);
    await expect(
      decideSummerCard({
        id: stored().id,
        decision: 'reject',
        comment: null,
        decidedBy: null,
      })
    ).resolves.toEqual({ outcome: 'not_found' });
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  selectLimit: vi.fn(),
  updateSet: vi.fn(),
  updateReturning: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({
  db: {
    select: () => ({
      from: () => ({
        where: () => ({ limit: hoisted.selectLimit }),
      }),
    }),
    update: () => ({
      set: (values: unknown) => {
        hoisted.updateSet(values);
        return { where: () => ({ returning: hoisted.updateReturning }) };
      },
    }),
  },
}));

const { summerCardId, summerCardRevision } = await import(
  './summer-card-digest'
);
const { decideNativeSummerCard, getSummerCard } = await import(
  './summer-cards.server'
);

const NOW = new Date('2026-09-26T10:00:00.000Z');

describe('native Summer taste decision at the source', () => {
  const id = summerCardId('taste-fixture');
  const revisionRow = {
    id,
    kind: 'taste',
    product: 'company',
    idempotencyKey: 'taste-fixture',
    payloadDigest: 'fixture-digest',
    title: 'Use the new design?',
    body: 'A synthetic taste decision.',
    recommendation: 'Use the narrower crop.',
    defaultIfSilent: null,
    recipient: null,
    amountUsd: null,
    evidence: [],
    status: 'pending',
    comment: null,
    decidedBy: null,
    createdAt: NOW.toISOString(),
    decidedAt: null,
    decideBy: '2026-09-27T10:00:00.000Z',
  };

  beforeEach(() => vi.clearAllMocks());

  async function currentRevision() {
    hoisted.selectLimit.mockResolvedValueOnce([{ value: revisionRow }]);
    const card = await getSummerCard(id);
    if (!card) throw new Error('Missing fixture');
    return summerCardRevision(card);
  }

  it('settles the exact revision once, replays after a partial failure, and protects the receipt', async () => {
    const revision = await currentRevision();
    hoisted.selectLimit.mockResolvedValueOnce([{ value: revisionRow }]);
    hoisted.updateReturning.mockResolvedValueOnce([{ key: id }]);
    const decision = {
      id,
      revision,
      decision: 'approve' as const,
      decidedBy: 'founder',
    };
    await expect(decideNativeSummerCard(decision, NOW)).resolves.toEqual({
      outcome: 'recorded',
      duplicate: false,
    });

    const written = hoisted.updateSet.mock.calls[0]?.[0].value;
    expect(written).toMatchObject({
      status: 'approved',
      nativeDecisionRevision: revision,
    });
    hoisted.selectLimit.mockResolvedValue([{ value: written }]);
    await expect(decideNativeSummerCard(decision, NOW)).resolves.toEqual({
      outcome: 'recorded',
      duplicate: true,
    });
    await expect(
      decideNativeSummerCard({ ...decision, decision: 'reject' }, NOW)
    ).resolves.toEqual({ outcome: 'conflict' });
    const projected = await getSummerCard(id);
    expect(projected).not.toHaveProperty('nativeDecisionRevision');
    expect(hoisted.updateSet).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ value: written })
    );
  });

  it.each([
    [{ kind: 'spend' }, 'unsupported'],
    [{ kind: 'outbound' }, 'unsupported'],
    [{ kind: 'decision' }, 'unsupported'],
    [{ idempotencyKey: 'claim-verification_fixture' }, 'unsupported'],
    [{ idempotencyKey: 'design-loop_promotion_candidate' }, 'unsupported'],
    [{ decideBy: '2026-09-26T10:00:00.000Z' }, 'closed'],
    [{ decideBy: 'not-a-date' }, 'closed'],
    [{ status: 'rejected' }, 'closed'],
    [{ title: 'Changed since the list was read' }, 'conflict'],
  ])(
    'refuses a stale or out-of-scope source %j without a mutation',
    async (change, outcome) => {
      const revision = await currentRevision();
      hoisted.selectLimit.mockResolvedValueOnce([
        { value: { ...revisionRow, ...change } },
      ]);
      await expect(
        decideNativeSummerCard(
          { id, revision, decision: 'reject', decidedBy: 'founder' },
          NOW
        )
      ).resolves.toEqual({ outcome });
      expect(hoisted.updateSet).not.toHaveBeenCalled();
    }
  );

  it('keeps outdated visual evidence from being decided', async () => {
    const revision = await currentRevision();
    hoisted.selectLimit.mockResolvedValueOnce([
      {
        value: {
          ...revisionRow,
          buyerScreenshot: {
            screenId: 'landing/homepage',
            screenName: 'Homepage',
            capturedAt: '2026-09-10T10:00:00.000Z',
            runId: 'fixture',
            surfaceId: 'homepage',
          },
        },
      },
    ]);
    await expect(
      decideNativeSummerCard(
        { id, revision, decision: 'approve', decidedBy: 'founder' },
        NOW
      )
    ).resolves.toEqual({ outcome: 'closed' });
    expect(hoisted.updateSet).not.toHaveBeenCalled();
  });

  it('does not mistake a source edit racing the compare-and-set for a recorded decision', async () => {
    const revision = await currentRevision();
    hoisted.selectLimit
      .mockResolvedValueOnce([{ value: revisionRow }])
      .mockResolvedValueOnce([
        { value: { ...revisionRow, title: 'Racing update' } },
      ]);
    hoisted.updateReturning.mockResolvedValueOnce([]);
    await expect(
      decideNativeSummerCard(
        { id, revision, decision: 'approve', decidedBy: 'founder' },
        NOW
      )
    ).resolves.toEqual({ outcome: 'conflict' });
    expect(hoisted.updateSet).toHaveBeenCalledOnce();
  });

  it('treats a missing source as closed', async () => {
    hoisted.selectLimit.mockResolvedValueOnce([]);
    await expect(
      decideNativeSummerCard(
        {
          id,
          revision: 'a'.repeat(32),
          decision: 'reject',
          decidedBy: 'founder',
        },
        NOW
      )
    ).resolves.toEqual({ outcome: 'closed' });
    expect(hoisted.updateSet).not.toHaveBeenCalled();
  });
});

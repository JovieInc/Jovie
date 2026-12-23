import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const state = {
    selectRows: [] as unknown[][],
    updates: [] as Array<Record<string, unknown>>,
    lastRows: [] as unknown[],
    lockedRows: null as unknown[] | null,
  };
  const query = (rows: unknown[]) => {
    const result = Object.assign(Promise.resolve(rows), {
      limit: vi.fn().mockResolvedValue(rows),
      orderBy: vi.fn(() => ({ limit: vi.fn().mockResolvedValue(rows) })),
      for: vi.fn(() => ({ limit: vi.fn().mockResolvedValue(rows) })),
    });
    return { from: vi.fn(() => ({ where: vi.fn(() => result) })) };
  };
  return {
    state,
    select: vi.fn(() => {
      state.lastRows = state.selectRows.shift() ?? [];
      return query(state.lastRows);
    }),
    lockedSelect: vi.fn(() =>
      query(
        (state.lockedRows ?? state.lastRows).map(row => ({
          userId: 'u1',
          ...(row as Record<string, unknown>),
        }))
      )
    ),
    update: vi.fn(() => ({
      set: vi.fn((args: Record<string, unknown>) => {
        state.updates.push(args);
        return { where: vi.fn().mockResolvedValue(undefined) };
      }),
    })),
    recordStage: vi.fn().mockResolvedValue(true),
    getArtist: vi.fn(),
    isSpotifyAvailable: vi.fn().mockReturnValue(true),
    fileCard: vi.fn().mockResolvedValue(undefined),
    queueRecheck: vi.fn().mockResolvedValue(undefined),
  };
});

vi.mock('./reach-recheck-queue.server', () => ({
  queueClaimReachRecheck: mocks.queueRecheck,
}));

vi.mock('./claim-verification-review.server', () => ({
  fileClaimVerificationCard: mocks.fileCard,
}));

vi.mock('@/lib/db', () => ({
  db: { select: mocks.select, update: mocks.update },
}));
vi.mock('@/lib/db/legacy-transaction', () => ({
  runAtomicDbOperation: (op: (tx: unknown) => Promise<unknown>) =>
    op({ select: mocks.lockedSelect, update: mocks.update }),
}));
vi.mock('@/lib/acquisition/artist-offer-funnel.server', () => ({
  recordArtistOfferStage: mocks.recordStage,
}));
vi.mock('@/lib/spotify', () => ({
  isSpotifyAvailable: mocks.isSpotifyAvailable,
  spotifyClient: { getArtist: mocks.getArtist },
}));
vi.mock('@/lib/utils/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn() },
}));

import { buildClaimVerificationRequest } from './claim-verification';
import {
  getClaimVerificationReach,
  markClaimVerificationsPaid,
  requestClaimVerification,
} from './claim-verification.server';
import { buildReachHold, isReachHold, UNKNOWN_CLAIM_REACH } from './reach-hold';

const requestedAt = new Date('2026-10-21T08:00:00.000Z');
const paidAt = new Date('2026-10-21T08:05:00.000Z');
const awaiting = buildClaimVerificationRequest({
  spotifyArtistId: 'famous',
  artistName: 'Famous',
  reach: 2_400_000,
  paid: false,
  now: requestedAt,
});

describe('claim verification persistence', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.state.selectRows = [];
    mocks.state.updates = [];
    mocks.state.lastRows = [];
    mocks.state.lockedRows = null;
    mocks.isSpotifyAvailable.mockReturnValue(true);
  });
  it('uses a stored follower count before asking Spotify', async () => {
    mocks.state.selectRows = [[{ followers: 120_000, name: 'Famous' }]];
    await expect(getClaimVerificationReach('famous')).resolves.toBe(120_000);
    expect(mocks.getArtist).not.toHaveBeenCalled();
  });
  it('falls back to Spotify and lets low-reach artists through', async () => {
    mocks.state.selectRows = [[]];
    mocks.getArtist.mockResolvedValue({ followerCount: 900, name: 'Indie' });
    await expect(getClaimVerificationReach('indie')).resolves.toBeNull();
  });
  it('fails closed when Spotify is asked and does not answer', async () => {
    mocks.state.selectRows = [[]];
    mocks.getArtist.mockRejectedValue(new Error('403'));
    await expect(getClaimVerificationReach('x')).resolves.toBe(
      UNKNOWN_CLAIM_REACH
    );
  });
  it('keeps the self-serve path when Spotify is not configured', async () => {
    mocks.state.selectRows = [[]];
    mocks.isSpotifyAvailable.mockReturnValue(false);
    await expect(getClaimVerificationReach('x')).resolves.toBeNull();
    expect(mocks.getArtist).not.toHaveBeenCalled();
  });
  it('holds a claim with unknown reach, files no card and queues the recheck', async () => {
    mocks.state.selectRows = [[{ settings: { keep: true }, handle: 'h' }]];
    const record = await requestClaimVerification({
      profileId: 'p1',
      spotifyArtistId: 'unknown-artist',
      artistName: 'Maybe Famous',
      reach: UNKNOWN_CLAIM_REACH,
      paid: false,
      now: requestedAt,
    });

    expect(isReachHold(record)).toBe(true);
    expect(record.status).toBe('pending_verification');
    expect(record.reach.value).toBe(0);
    expect(mocks.state.updates[0]?.settings).toMatchObject({
      keep: true,
      claimVerification: {
        reachUnknown: true,
        spotifyArtistId: 'unknown-artist',
      },
    });
    expect(mocks.fileCard).not.toHaveBeenCalled();
    expect(mocks.recordStage).not.toHaveBeenCalled();
    expect(mocks.queueRecheck).toHaveBeenCalledWith('p1', 'unknown-artist');
  });
  it('re-queues the recheck for a held claim instead of filing a card', async () => {
    const hold = buildReachHold({
      spotifyArtistId: 'unknown-artist',
      artistName: null,
      paid: false,
      now: requestedAt,
    });
    mocks.state.selectRows = [
      [{ settings: { claimVerification: hold }, handle: 'h' }],
    ];
    const record = await requestClaimVerification({
      profileId: 'p1',
      spotifyArtistId: 'unknown-artist',
      artistName: null,
      reach: UNKNOWN_CLAIM_REACH,
      paid: false,
    });

    expect(record).toEqual(hold);
    expect(mocks.state.updates).toHaveLength(0);
    expect(mocks.fileCard).not.toHaveBeenCalled();
    expect(mocks.queueRecheck).toHaveBeenCalledWith('p1', 'unknown-artist');
  });
  it('stores an awaiting_payment request without touching other settings', async () => {
    mocks.state.selectRows = [[{ settings: { keep: true } }]];
    const record = await requestClaimVerification({
      profileId: 'p1',
      spotifyArtistId: 'famous',
      artistName: 'Famous',
      reach: 2_400_000,
      paid: false,
      acquisitionId: 'journey-1',
      now: requestedAt,
    });
    expect(record.status).toBe('awaiting_payment');
    expect(mocks.state.updates[0]?.settings).toEqual({
      keep: true,
      claimVerification: { ...awaiting, acquisitionId: 'journey-1' },
    });
    expect(mocks.fileCard).not.toHaveBeenCalled();
    expect(mocks.recordStage).not.toHaveBeenCalled();
  });
  it('never overwrites an open request with a different artist', async () => {
    mocks.state.selectRows = [
      [
        {
          settings: { keep: true, claimVerification: awaiting },
          handle: 'famous',
        },
      ],
    ];
    const record = await requestClaimVerification({
      profileId: 'p1',
      spotifyArtistId: 'intruder',
      artistName: 'Intruder',
      reach: 90_000,
      paid: false,
      now: paidAt,
    });
    expect(record).toEqual(awaiting);
    expect([
      mocks.state.updates,
      mocks.fileCard.mock.calls,
      mocks.recordStage.mock.calls,
    ]).toEqual([[], [], []]);
  });
  it('never overwrites a paid request with a different artist', async () => {
    const paid = buildClaimVerificationRequest({
      spotifyArtistId: 'famous',
      artistName: 'Famous',
      reach: 2_400_000,
      paid: true,
      now: requestedAt,
    });
    mocks.state.selectRows = [
      [{ settings: { claimVerification: paid }, handle: 'famous' }],
    ];
    const record = await requestClaimVerification({
      profileId: 'p1',
      spotifyArtistId: 'intruder',
      artistName: 'Intruder',
      reach: 90_000,
      paid: true,
      now: paidAt,
    });
    expect(record).toEqual(paid);
    expect([mocks.state.updates, mocks.fileCard.mock.calls]).toEqual([[], []]);
  });
  it('records payment on a reach hold without releasing it or filing a card', async () => {
    const hold = buildReachHold({
      spotifyArtistId: 'unknown-artist',
      artistName: null,
      paid: false,
      now: requestedAt,
    });
    mocks.state.selectRows = [
      [{ settings: { keep: true, claimVerification: hold }, handle: 'h' }],
    ];
    const record = await requestClaimVerification({
      profileId: 'p1',
      spotifyArtistId: hold.spotifyArtistId,
      artistName: null,
      reach: UNKNOWN_CLAIM_REACH,
      paid: true,
      acquisitionId: 'journey-paid',
      now: paidAt,
    });
    expect(record).toMatchObject({
      ...hold,
      paidAt: paidAt.toISOString(),
      acquisitionId: 'journey-paid',
    });
    expect(isReachHold(record)).toBe(true);
    expect(mocks.state.updates[0]?.settings).toEqual({
      keep: true,
      claimVerification: record,
    });
    expect(mocks.fileCard).not.toHaveBeenCalled();
    expect(mocks.queueRecheck).toHaveBeenCalledWith('p1', 'unknown-artist');
  });
  it('persists webhook payment during a reach hold exactly once without review', async () => {
    const hold = buildReachHold({
      spotifyArtistId: 'unknown-artist',
      artistName: null,
      paid: false,
      now: requestedAt,
    });
    mocks.state.selectRows = [
      [{ id: 'p1', handle: 'h', settings: { claimVerification: hold } }],
    ];
    await expect(
      markClaimVerificationsPaid({
        appUserId: 'u1',
        paidAt,
        acquisitionId: 'journey-paid',
      })
    ).resolves.toBe(1);
    const stored = mocks.state.updates[0]?.settings;
    expect(stored).toMatchObject({
      claimVerification: {
        ...hold,
        paidAt: paidAt.toISOString(),
        acquisitionId: 'journey-paid',
      },
    });
    expect(mocks.fileCard).not.toHaveBeenCalled();
    mocks.state.selectRows = [[{ id: 'p1', handle: 'h', settings: stored }]];
    await expect(
      markClaimVerificationsPaid({
        appUserId: 'u1',
        paidAt: new Date('2026-10-21T09:00:00.000Z'),
        acquisitionId: 'different-journey',
      })
    ).resolves.toBe(0);
    expect(mocks.state.updates).toHaveLength(1);
    expect(mocks.recordStage).toHaveBeenCalledTimes(1);
    expect(mocks.fileCard).not.toHaveBeenCalled();
  });

  it('does not resurrect a hold when reach resolves between the payment read and write', async () => {
    const hold = buildReachHold({
      spotifyArtistId: 'famous',
      artistName: 'Famous',
      paid: false,
      now: requestedAt,
    });
    const resolved = {
      ...awaiting,
      status: 'pending_verification',
      proofOnly: true,
      proofCode: 'kept-code',
      reach: { ...awaiting.reach, value: 900 },
    };
    mocks.state.selectRows = [
      [{ id: 'p1', handle: 'h', settings: { claimVerification: hold } }],
    ];
    mocks.state.lockedRows = [
      {
        id: 'p1',
        handle: 'h',
        userId: 'u1',
        settings: { keep: 'newer-setting', claimVerification: resolved },
      },
    ];
    await expect(
      markClaimVerificationsPaid({
        appUserId: 'u1',
        paidAt,
        acquisitionId: 'journey-paid',
      })
    ).resolves.toBe(1);
    expect(mocks.state.updates[0]?.settings).toEqual({
      keep: 'newer-setting',
      claimVerification: {
        ...resolved,
        paidAt: paidAt.toISOString(),
        acquisitionId: 'journey-paid',
      },
    });
    expect(mocks.fileCard).toHaveBeenCalledWith(
      expect.objectContaining({
        record: expect.objectContaining({
          proofCode: 'kept-code',
          paidAt: paidAt.toISOString(),
        }),
      })
    );
  });

  it.each([
    ['owner', { userId: 'u2', settings: { claimVerification: awaiting } }],
    [
      'artist',
      {
        settings: {
          claimVerification: { ...awaiting, spotifyArtistId: 'another' },
        },
      },
    ],
    [
      'request',
      {
        settings: {
          claimVerification: {
            ...awaiting,
            requestedAt: '2026-10-22T08:00:00Z',
          },
        },
      },
    ],
  ])(
    'does not apply an old payment candidate after its %s changes',
    async (_label, changed) => {
      mocks.state.selectRows = [
        [{ id: 'p1', handle: 'h', settings: { claimVerification: awaiting } }],
      ];
      mocks.state.lockedRows = [{ id: 'p1', handle: 'h', ...changed }];
      await expect(
        markClaimVerificationsPaid({
          appUserId: 'u1',
          paidAt,
          acquisitionId: 'journey-paid',
        })
      ).resolves.toBe(0);
      expect(mocks.state.updates).toHaveLength(0);
      expect(mocks.fileCard).not.toHaveBeenCalled();
    }
  );

  it('records the pending-verification stage when the requester already pays', async () => {
    mocks.state.selectRows = [[{ settings: {}, handle: 'requester' }]];
    await requestClaimVerification({
      profileId: 'p1',
      spotifyArtistId: 'famous',
      artistName: 'Famous',
      reach: 2_400_000,
      paid: true,
      acquisitionId: 'journey-1',
      now: requestedAt,
    });
    expect(mocks.recordStage).toHaveBeenCalledWith(
      'journey-1',
      'pending-verification',
      requestedAt
    );
    expect(mocks.fileCard).toHaveBeenCalledWith(
      expect.objectContaining({ profileId: 'p1', handle: 'requester' })
    );
  });

  it('transitions every awaiting request on payment and records the stage once', async () => {
    mocks.state.selectRows = [
      [
        {
          id: 'p1',
          handle: 'requester',
          settings: { claimVerification: awaiting },
        },
        { id: 'p2', handle: 'other', settings: {} },
      ],
    ];
    await expect(
      markClaimVerificationsPaid({
        appUserId: 'u1',
        paidAt,
        acquisitionId: 'journey-1',
      })
    ).resolves.toBe(1);
    expect(mocks.state.updates).toHaveLength(1);
    expect(mocks.state.updates[0]?.settings).toMatchObject({
      claimVerification: {
        status: 'pending_verification',
        paidAt: paidAt.toISOString(),
        requestedAt: requestedAt.toISOString(),
      },
    });
    expect(mocks.recordStage).toHaveBeenCalledWith(
      'journey-1',
      'pending-verification',
      paidAt
    );
    expect(mocks.fileCard).toHaveBeenCalledTimes(1);
    expect(mocks.fileCard).toHaveBeenCalledWith({
      profileId: 'p1',
      handle: 'requester',
      requesterEmail: null,
      record: expect.objectContaining({
        status: 'pending_verification',
        acquisitionId: 'journey-1',
      }),
    });
  });

  it('replays the review card on a webhook retry without a second transition', async () => {
    const pending = {
      ...awaiting,
      status: 'pending_verification',
      paidAt: paidAt.toISOString(),
    };
    mocks.state.selectRows = [
      [
        {
          id: 'p1',
          handle: 'requester',
          settings: { claimVerification: pending },
        },
      ],
    ];
    await expect(
      markClaimVerificationsPaid({
        appUserId: 'u1',
        paidAt,
        acquisitionId: null,
      })
    ).resolves.toBe(0);
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.fileCard).toHaveBeenCalledWith(
      expect.objectContaining({ profileId: 'p1', record: pending })
    );
  });

  it('is a no-op for buyers without an open request (the wedge path)', async () => {
    mocks.state.selectRows = [[{ id: 'p1', settings: {} }]];
    await expect(
      markClaimVerificationsPaid({
        appUserId: 'u1',
        paidAt,
        acquisitionId: 'journey-1',
      })
    ).resolves.toBe(0);
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.recordStage).not.toHaveBeenCalled();
    expect(mocks.fileCard).not.toHaveBeenCalled();
  });
});

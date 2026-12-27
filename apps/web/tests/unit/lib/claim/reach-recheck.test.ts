import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const state = { rows: [] as unknown[], updates: [] as unknown[] };
  const limit = vi.fn(async () => state.rows);
  const chain = {
    from: vi.fn(),
    leftJoin: vi.fn(),
    where: vi.fn(),
    for: vi.fn(),
    limit,
  };
  chain.from.mockReturnValue(chain);
  chain.leftJoin.mockReturnValue(chain);
  chain.where.mockReturnValue(chain);
  chain.for.mockReturnValue(chain);
  const update = vi.fn(() => ({
    set: vi.fn((values: unknown) => {
      state.updates.push(values);
      return { where: vi.fn().mockResolvedValue(undefined) };
    }),
  }));
  return {
    searchArtists: vi.fn(),
    alertSet: vi.fn().mockResolvedValue('OK'),
    alertDel: vi.fn(),
    state,
    limit,
    select: vi.fn(() => chain),
    update,
    lookupReach: vi.fn(),
    fileCard: vi.fn().mockResolvedValue(undefined),
    assertIdentity: vi.fn().mockResolvedValue(undefined),
    lockIdentity: vi.fn().mockResolvedValue(undefined),
    recordCreated: vi.fn().mockResolvedValue(undefined),
    scheduleReview: vi.fn(),
    enqueueImport: vi.fn().mockResolvedValue('import-job'),
    markImportFailed: vi.fn().mockResolvedValue(undefined),
    enqueueOpenRetryJob: vi.fn().mockResolvedValue('recheck-job'),
    report: vi.fn().mockResolvedValue(undefined),
    slack: vi.fn().mockResolvedValue(undefined),
  };
});

vi.mock('@/lib/redis', () => ({
  getRedis: () => ({ set: mocks.alertSet, del: mocks.alertDel }),
}));
vi.mock('@/lib/spotify', () => ({
  spotifyClient: { searchArtists: mocks.searchArtists },
}));
vi.mock('@/lib/claim/artist-reach.server', () => ({
  lookupArtistReach: mocks.lookupReach,
}));
vi.mock('@/lib/cache/profile', () => ({ invalidateProfileCache: vi.fn() }));
vi.mock('@/lib/email/first-publication', () => ({ firstPublication: vi.fn() }));

vi.mock('@/lib/db', () => ({
  db: { select: mocks.select, update: mocks.update },
}));
vi.mock('@/lib/db/legacy-transaction', () => ({
  runAtomicDbOperation: (op: (tx: unknown) => Promise<unknown>) =>
    op({ select: mocks.select, update: mocks.update }),
}));
vi.mock('@/lib/ingestion/jobs/open-retry-job', () => ({
  enqueueOpenRetryJob: mocks.enqueueOpenRetryJob,
  IngestionRetryLaterError: class extends Error {},
  noOpenRetryJob: vi.fn(() => 'no-open-job'),
  RETRY_SWEEP_BATCH: 25,
  RETRY_SWEEP_WINDOW_MS: 1000,
}));
vi.mock('@/lib/onboarding/spotify-import-retry', () => ({
  enqueueSpotifyImportRetry: mocks.enqueueImport,
  markSpotifyImportFailed: mocks.markImportFailed,
  reportSafely: mocks.report,
  sendSpotifyOutageSlackAlert: mocks.slack,
}));
vi.mock('@/lib/claim/claim-verification.server', () => ({
  lookupArtistReach: mocks.lookupReach,
}));
vi.mock('@/lib/claim/claim-verification-review.server', () => ({
  fileClaimVerificationCard: mocks.fileCard,
}));
vi.mock('@/lib/profile/spotify-profile-identity', () => {
  class SpotifyProfileIdentityConflictError extends Error {}
  return {
    assertSpotifyProfileIdentityAvailable: mocks.assertIdentity,
    lockSpotifyProfileIdentity: mocks.lockIdentity,
    SpotifyProfileIdentityConflictError,
  };
});
vi.mock('@/lib/claim/self-serve-claim-proof.server', async () => {
  const { buildSelfServeClaimProof, withClaimVerification } = await import(
    '@/lib/claim/claim-verification'
  );
  return {
    prepareSelfServeClaimProof: vi.fn(input => {
      const record = buildSelfServeClaimProof({
        ...input,
        proofCode: 'proof-code',
        now: new Date('2026-11-29T04:00:00Z'),
      });
      return {
        record,
        apply: (settings: Record<string, unknown>) =>
          record ? withClaimVerification(settings, record) : settings,
        recordCreated: mocks.recordCreated,
        scheduleReview: mocks.scheduleReview,
      };
    }),
  };
});

import { buildReachHold } from '@/lib/claim/reach-hold';
import {
  processClaimReachRecheckJob,
  requeueHeldClaimReach,
} from '@/lib/claim/reach-recheck.server';
import { queueClaimReachRecheck } from '@/lib/claim/reach-recheck-queue.server';

const SWEEP_NOW = new Date('2026-11-29T04:00:00.000Z');
const payload = { creatorProfileId: 'p1', spotifyArtistId: 'artist-1' };
const hold = buildReachHold({
  spotifyArtistId: 'artist-1',
  artistName: 'Held Artist',
  paid: false,
  now: new Date('2026-11-29T03:40:00.000Z'),
});

function heldProfile(overrides: Record<string, unknown> = {}) {
  return {
    id: 'p1',
    handle: 'held',
    settings: { keep: true, claimVerification: hold },
    spotifyId: null,
    isClaimed: true,
    userId: 'u1',
    isAdmin: false,
    ...overrides,
  };
}

type StoredSettings = { settings: Record<string, unknown> };

describe('processClaimReachRecheckJob', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.state.updates = [];
    mocks.state.rows = [heldProfile()];
  });

  it('keeps the claim held and retries while Spotify still cannot confirm reach', async () => {
    mocks.lookupReach.mockResolvedValue({
      followers: null,
      name: null,
      unavailable: true,
    });

    await expect(processClaimReachRecheckJob(payload)).rejects.toThrow(
      /Spotify still cannot confirm reach/
    );
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.assertIdentity).not.toHaveBeenCalled();
  });

  it('turns a large artist into the ordinary verification request, never a link', async () => {
    mocks.lookupReach.mockResolvedValue({ followers: 2_400_000, name: 'Big' });

    await expect(processClaimReachRecheckJob(payload)).resolves.toEqual({
      creatorProfileId: 'p1',
      outcome: 'verification',
    });
    const [stored] = mocks.state.updates as StoredSettings[];
    expect(stored.settings).toMatchObject({
      keep: true,
      claimVerification: {
        status: 'awaiting_payment',
        reach: { value: 2_400_000 },
        requestedAt: hold.requestedAt,
      },
    });
    expect(stored.settings.claimVerification).not.toHaveProperty(
      'reachUnknown'
    );
    expect(stored).not.toHaveProperty('spotifyId');
    expect(mocks.assertIdentity).not.toHaveBeenCalled();
  });

  it.each([true, false])(
    'does not bind or silently publish a pre-policy hold (claimed %s)',
    async isClaimed => {
      mocks.state.rows = [
        heldProfile({ isClaimed, userId: isClaimed ? 'u1' : null }),
      ];
      mocks.lookupReach.mockResolvedValue({ followers: 900, name: 'Indie' });
      expect(await processClaimReachRecheckJob(payload)).toMatchObject({
        outcome: 'resolved',
      });
      const [stored] = mocks.state.updates as StoredSettings[];
      expect(stored).not.toHaveProperty('spotifyId');
      expect(stored).not.toHaveProperty('isPublic');
      expect(stored.settings.claimVerification).toMatchObject({
        reach: { value: 900 },
      });
      expect(mocks.fileCard).not.toHaveBeenCalled();
      expect(mocks.assertIdentity).not.toHaveBeenCalled();
      expect(mocks.enqueueImport).not.toHaveBeenCalled();
    }
  );

  it('skips a claim that is no longer held for this artist', async () => {
    mocks.state.rows = [heldProfile({ settings: { keep: true } })];

    await expect(processClaimReachRecheckJob(payload)).resolves.toMatchObject({
      outcome: 'skipped',
    });
    expect(mocks.lookupReach).not.toHaveBeenCalled();
  });

  it.each([
    ['withdrawn', { settings: { keep: true } }],
    [
      'decided',
      { settings: { claimVerification: { ...hold, status: 'rejected' } } },
    ],
    [
      'new artist',
      {
        settings: {
          claimVerification: { ...hold, spotifyArtistId: 'artist-2' },
        },
      },
    ],
    [
      'new request',
      {
        settings: {
          claimVerification: { ...hold, requestedAt: '2026-11-29T03:50:00Z' },
        },
      },
    ],
    ['new owner', { userId: 'u2' }],
    ['new binding', { spotifyId: 'artist-2' }],
  ])(
    'does not overwrite a %s claim while Spotify is answering',
    async (_label, changed) => {
      mocks.lookupReach.mockImplementationOnce(async () => {
        mocks.state.rows = [heldProfile(changed)];
        return { followers: 900, name: 'Indie' };
      });
      await expect(processClaimReachRecheckJob(payload)).resolves.toMatchObject(
        { outcome: 'skipped' }
      );
      expect(mocks.update).not.toHaveBeenCalled();
      expect(mocks.fileCard).not.toHaveBeenCalled();
      expect(mocks.enqueueImport).not.toHaveBeenCalled();
    }
  );

  it('also fences the large-artist verification write after a concurrent decision', async () => {
    mocks.lookupReach.mockImplementationOnce(async () => {
      mocks.state.rows = [
        heldProfile({
          settings: { claimVerification: { ...hold, status: 'verified' } },
        }),
      ];
      return { followers: 2_400_000 };
    });
    await expect(processClaimReachRecheckJob(payload)).resolves.toMatchObject({
      outcome: 'skipped',
    });
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.fileCard).not.toHaveBeenCalled();
  });

  it.each([900, 2_400_000])(
    'keeps a payment and proof history received during the reach lookup (%i followers)',
    async followers => {
      const paid = {
        ...hold,
        paidAt: '2026-11-29T03:55:00Z',
        acquisitionId: 'journey-1',
        proofCode: 'existing-code',
        proofAttempts: [
          {
            at: '2026-11-29T03:50:00Z',
            outcome: 'no_match',
            host: 'example.com',
          },
        ],
      };
      mocks.lookupReach.mockImplementationOnce(async () => {
        mocks.state.rows = [
          heldProfile({
            settings: { keep: 'new setting', claimVerification: paid },
          }),
        ];
        return { followers };
      });
      await expect(processClaimReachRecheckJob(payload)).resolves.toMatchObject(
        {
          outcome: followers < 50_000 ? 'resolved' : 'verification',
        }
      );
      const [stored] = mocks.state.updates as StoredSettings[];
      expect(stored.settings).toMatchObject({
        keep: 'new setting',
        claimVerification: {
          status: 'pending_verification',
          requestedAt: hold.requestedAt,
          paidAt: paid.paidAt,
          acquisitionId: paid.acquisitionId,
          proofCode: paid.proofCode,
          proofAttempts: paid.proofAttempts,
          reach: { value: followers },
        },
      });
      expect(stored.settings.claimVerification).not.toHaveProperty(
        'reachUnknown'
      );
    }
  );

  describe('typed name hold', () => {
    const job = { creatorProfileId: 'p1', spotifyArtistId: null };
    const name = 'Invented Finch';
    const row = heldProfile({
      displayName: name,
      isPublic: false,
      settings: {
        claimNameHold: { name, requestedAt: SWEEP_NOW.toISOString() },
        keep: true,
      },
    });
    beforeEach(() => {
      mocks.state.rows = [row];
      mocks.searchArtists.mockResolvedValue([]);
    });
    it('publishes once after recovery', async () => {
      expect(await processClaimReachRecheckJob(job)).toMatchObject({
        outcome: 'resolved',
      });
      expect(mocks.state.updates[0]).toMatchObject({
        isPublic: true,
        settings: { keep: true },
      });
      mocks.state.rows = [
        { ...row, ...(mocks.state.updates[0] as StoredSettings) },
      ];
      expect(await processClaimReachRecheckJob(job)).toMatchObject({
        outcome: 'skipped',
      });
      expect(mocks.searchArtists).toHaveBeenCalledOnce();
      expect(mocks.update).toHaveBeenCalledOnce();
    });
    it('respects an owner opt-out', async () => {
      mocks.state.rows = [{ ...row, ownerPublicationChoice: false }];
      await processClaimReachRecheckJob(job);
      expect(mocks.state.updates[0]).not.toHaveProperty('isPublic', true);
    });
    it('retains custody on a second outage', async () => {
      mocks.searchArtists.mockRejectedValueOnce(new Error('down'));
      await expect(processClaimReachRecheckJob(job)).rejects.toThrow(
        /unavailable/
      );
      expect(mocks.update).not.toHaveBeenCalled();
    });
    it('discards an answer racing a rename and checks the new name', async () => {
      mocks.searchArtists.mockImplementationOnce(async () => {
        mocks.state.rows = [{ ...row, displayName: 'Invented Sparrow' }];
        return [];
      });
      await expect(processClaimReachRecheckJob(job)).rejects.toThrow(/changed/);
      expect(mocks.update).not.toHaveBeenCalled();
      await processClaimReachRecheckJob(job);
      expect(mocks.searchArtists.mock.calls[1][0]).toBe('invented sparrow');
    });
    it.each([0, 60000])(
      'hands known names to the existing verification flow (%i)',
      async followerCount => {
        mocks.searchArtists.mockResolvedValue([
          { name, spotifyId: 'artist-1', followerCount },
        ]);
        mocks.lookupReach.mockResolvedValue({ followers: null });
        await processClaimReachRecheckJob(job);
        expect(mocks.state.updates[0]).toMatchObject({
          isPublic: false,
          settings: {
            claimVerification: {
              proofOnly: true,
              status: 'pending_verification',
              spotifyArtistId: 'artist-1',
            },
          },
        });
        expect(mocks.state.updates[0]).not.toHaveProperty(
          'settings.claimNameHold'
        );
        expect(mocks.fileCard).toHaveBeenCalledTimes(followerCount ? 1 : 0);
        expect(mocks.enqueueOpenRetryJob).toHaveBeenCalledTimes(
          followerCount ? 0 : 1
        );
      }
    );
  });

  it('rejects a malformed payload', async () => {
    await expect(processClaimReachRecheckJob({})).rejects.toThrow();
  });
});

describe('queueClaimReachRecheck', () => {
  beforeEach(() => vi.clearAllMocks());

  it('queues every profile but shares one anonymous outage alert', async () => {
    mocks.alertSet.mockResolvedValueOnce('OK').mockResolvedValueOnce(null);
    await queueClaimReachRecheck('p1', null);
    await queueClaimReachRecheck('p2', 'artist-1');
    expect(mocks.enqueueOpenRetryJob).toHaveBeenCalledTimes(2);
    expect(mocks.slack).toHaveBeenCalledOnce();
    expect(mocks.report).toHaveBeenCalledOnce();
  });

  it('queues the recheck and alerts at critical with Slack', async () => {
    await queueClaimReachRecheck('p1', 'artist-1');

    expect(mocks.enqueueOpenRetryJob).toHaveBeenCalledWith({
      jobType: 'claim_reach_recheck',
      subjectId: 'p1',
      payload: { creatorProfileId: 'p1', spotifyArtistId: 'artist-1' },
    });
    expect(mocks.report).toHaveBeenCalledWith(
      expect.stringContaining('claim held'),
      expect.any(Error),
      expect.objectContaining({
        alert: 'spotify_signup_degraded',
        recheckJobId: 'recheck-job',
      }),
      'critical'
    );
    expect(mocks.slack).toHaveBeenCalledWith(
      expect.stringContaining('finishes automatically')
    );
  });

  it('never throws when queuing fails, and says so in Slack', async () => {
    mocks.enqueueOpenRetryJob.mockRejectedValueOnce(new Error('db down'));

    await expect(
      queueClaimReachRecheck('p1', 'artist-1')
    ).resolves.toBeUndefined();
    expect(mocks.slack).toHaveBeenCalledWith(expect.stringContaining('FAILED'));
  });
});

describe('requeueHeldClaimReach', () => {
  beforeEach(() => vi.clearAllMocks());

  it('recovers missed name jobs without a Spotify id', async () => {
    mocks.state.rows = [{ id: 'p1', spotifyArtistId: null, nameHeld: true }];
    expect(await requeueHeldClaimReach()).toBe(1);
    expect(mocks.enqueueOpenRetryJob).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: { creatorProfileId: 'p1', spotifyArtistId: null },
      })
    );
  });

  it('re-queues held claims that have no recent recheck', async () => {
    mocks.state.rows = [
      { id: 'p1', spotifyArtistId: 'artist-1' },
      { id: 'p2', spotifyArtistId: null },
    ];

    await expect(requeueHeldClaimReach(SWEEP_NOW)).resolves.toBe(1);
    expect(mocks.enqueueOpenRetryJob).toHaveBeenCalledTimes(1);
  });

  it('never throws when the database is down', async () => {
    mocks.limit.mockRejectedValueOnce(new Error('db down'));

    await expect(requeueHeldClaimReach(SWEEP_NOW)).resolves.toBe(0);
    expect(mocks.report).toHaveBeenCalled();
  });
});

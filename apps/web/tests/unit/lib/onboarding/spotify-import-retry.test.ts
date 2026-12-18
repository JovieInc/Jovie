import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => {
  const limitMock = vi.fn();
  const chain = {
    from: vi.fn(),
    where: vi.fn(),
    orderBy: vi.fn(),
    limit: limitMock,
  };
  chain.from.mockReturnValue(chain);
  chain.where.mockReturnValue(chain);
  chain.orderBy.mockReturnValue(chain);
  return {
    chain,
    limitMock,
    selectMock: vi.fn(() => chain),
    insertJobWithDedupMock: vi.fn(),
    captureErrorMock: vi.fn(),
    sendSlackMessageMock: vi.fn(),
  };
});

vi.mock('@/lib/db', () => ({ db: { select: hoisted.selectMock } }));
vi.mock('@/lib/db/schema/profiles', () => ({
  creatorProfiles: { id: 'id', settings: 'settings' },
}));
vi.mock('@/lib/db/schema/ingestion', () => ({
  ingestionJobs: { id: 'id', dedupKey: 'dedup_key', status: 'status' },
}));
vi.mock('@/lib/ingestion/jobs/insert', () => ({
  insertJobWithDedup: hoisted.insertJobWithDedupMock,
}));
vi.mock('@/lib/error-tracking', () => ({
  captureError: hoisted.captureErrorMock,
}));
vi.mock('@/lib/notifications/providers/slack', () => ({
  sendSlackMessage: hoisted.sendSlackMessageMock,
}));

import {
  deriveSpotifyImportStatus,
  queueSpotifyImportRetry,
  requeueFailedSpotifyImports,
  spotifyImportSweepSince,
} from '@/lib/onboarding/spotify-import-retry';

const spotify403 = Object.assign(new Error('Spotify API error: 403'), {
  statusCode: 403,
});

describe('queueSpotifyImportRetry', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.captureErrorMock.mockResolvedValue(undefined);
    hoisted.sendSlackMessageMock.mockResolvedValue({ status: 'sent' });
    hoisted.limitMock.mockResolvedValue([]);
    hoisted.insertJobWithDedupMock.mockResolvedValue('job-1');
  });

  it('queues a long-lived retry job for the profile when Spotify is down', async () => {
    await queueSpotifyImportRetry(
      'profile-1',
      { spotifyArtistId: 'artist-1' },
      spotify403
    );

    expect(hoisted.insertJobWithDedupMock).toHaveBeenCalledTimes(1);
    const job = hoisted.insertJobWithDedupMock.mock.calls[0][0];
    expect(job).toMatchObject({
      jobType: 'spotify_import_retry',
      status: 'pending',
      attempts: 0,
      maxAttempts: 24,
      payload: { creatorProfileId: 'profile-1', spotifyArtistId: 'artist-1' },
    });
    expect(JSON.parse(job.dedupKey)).toEqual([
      'spotify_import_retry',
      'profile-1',
      'artist-1',
      'initial',
    ]);
    expect(job.payload.dedupKey).toBe(job.dedupKey);
  });

  it('alerts loudly: Sentry at critical and a Slack message', async () => {
    await queueSpotifyImportRetry(
      'profile-1',
      { spotifyArtistId: 'artist-1' },
      spotify403
    );

    expect(hoisted.captureErrorMock).toHaveBeenCalledWith(
      'Spotify unavailable during sign-up; artist import queued for retry',
      spotify403,
      expect.objectContaining({
        alert: 'spotify_signup_degraded',
        creatorProfileId: 'profile-1',
        retryJobId: 'job-1',
      }),
      'critical'
    );
    expect(hoisted.sendSlackMessageMock).toHaveBeenCalledWith({
      text: expect.stringContaining('The account was created.'),
    });
    expect(hoisted.sendSlackMessageMock.mock.calls[0][0].text).toContain(
      'queued to retry'
    );
  });

  it('reuses an open retry instead of queuing a second one', async () => {
    hoisted.limitMock.mockResolvedValue([{ id: 'job-open' }]);

    await queueSpotifyImportRetry(
      'profile-1',
      { spotifyArtistId: 'artist-1' },
      spotify403
    );

    expect(hoisted.insertJobWithDedupMock).not.toHaveBeenCalled();
    expect(hoisted.captureErrorMock).toHaveBeenCalledWith(
      expect.any(String),
      spotify403,
      expect.objectContaining({ retryJobId: 'job-open' }),
      'critical'
    );
  });

  it('reuses a live successor admitted between the two reads', async () => {
    hoisted.limitMock
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'concurrent-job', status: 'pending' }]);
    await queueSpotifyImportRetry(
      'profile-1',
      { spotifyArtistId: 'artist-1' },
      spotify403
    );
    expect(hoisted.insertJobWithDedupMock).not.toHaveBeenCalled();
    expect(hoisted.captureErrorMock).toHaveBeenCalledWith(
      expect.any(String),
      spotify403,
      expect.objectContaining({ retryJobId: 'concurrent-job' }),
      'critical'
    );
  });

  it('gives an exhausted job one stable successor generation', async () => {
    hoisted.limitMock
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'exhausted-job', status: 'failed' }]);
    await queueSpotifyImportRetry(
      'profile-1',
      { spotifyArtistId: 'artist-1' },
      spotify403
    );
    expect(
      JSON.parse(hoisted.insertJobWithDedupMock.mock.calls[0][0].dedupKey)
    ).toEqual([
      'spotify_import_retry',
      'profile-1',
      'artist-1',
      'exhausted-job',
    ]);
  });

  it('uses the same key for concurrent requests and a different key for a different artist', async () => {
    await Promise.all([
      queueSpotifyImportRetry(
        'profile-1',
        { spotifyArtistId: 'artist-1' },
        spotify403
      ),
      queueSpotifyImportRetry(
        'profile-1',
        { spotifyArtistId: 'artist-1' },
        spotify403
      ),
      queueSpotifyImportRetry(
        'profile-1',
        { spotifyArtistId: 'artist-2' },
        spotify403
      ),
    ]);
    const keys = hoisted.insertJobWithDedupMock.mock.calls.map(
      ([job]) => job.dedupKey
    );
    expect(new Set(keys).size).toBe(2);
    expect(keys.filter(key => JSON.parse(key)[2] === 'artist-1')).toEqual([
      keys[0],
      keys[0],
    ]);
  });

  it('never throws when queuing and alerting both fail', async () => {
    hoisted.insertJobWithDedupMock.mockRejectedValue(new Error('db down'));
    hoisted.sendSlackMessageMock.mockRejectedValue(new Error('slack down'));
    hoisted.captureErrorMock.mockRejectedValue(new Error('sentry down'));

    await expect(
      queueSpotifyImportRetry(
        'profile-1',
        { spotifyArtistId: 'artist-1' },
        spotify403
      )
    ).resolves.toBeUndefined();
  });

  it('says in Slack when the retry could not be queued', async () => {
    hoisted.insertJobWithDedupMock.mockRejectedValue(new Error('db down'));

    await queueSpotifyImportRetry(
      'profile-1',
      { spotifyArtistId: 'artist-1' },
      ['Import failed: Spotify API error: 403']
    );

    const text = hoisted.sendSlackMessageMock.mock.calls[0][0].text;
    expect(text).toContain('needs a manual re-import');
    expect(text).toContain('Spotify API error: 403');
  });
});

describe('deriveSpotifyImportStatus', () => {
  const empty = {
    success: false,
    imported: 0,
    updated: 0,
    failed: 0,
    total: 0,
    sharedAlbums: 0,
    inFlightAlbums: 0,
    releases: [],
    errors: ['Import failed: Spotify API error: 403'],
  };

  it('is failed only when nothing came back', () => {
    expect(deriveSpotifyImportStatus(empty)).toBe('failed');
    expect(deriveSpotifyImportStatus({ ...empty, imported: 2 })).toBe(
      'complete'
    );
    expect(deriveSpotifyImportStatus({ ...empty, success: true })).toBe(
      'complete'
    );
  });

  it('treats an all-skipped catalog as failed so the retry machinery re-engages', () => {
    // Residue owned by another profile silently skipped every album
    // (Golden Path outage TIM-240): the status must say failed, not complete.
    expect(
      deriveSpotifyImportStatus({
        ...empty,
        total: 2,
        sharedAlbums: 2,
        errors: ['Skipped all 2 release(s)'],
      })
    ).toBe('failed');
    expect(
      deriveSpotifyImportStatus({
        ...empty,
        total: 2,
        inFlightAlbums: 2,
        errors: ['Skipped all 2 release(s)'],
      })
    ).toBe('failed');
    // A mixed catalog that imported at least one album stays complete.
    expect(
      deriveSpotifyImportStatus({
        ...empty,
        success: true,
        total: 2,
        imported: 1,
        sharedAlbums: 1,
        errors: [],
      })
    ).toBe('complete');
  });
});

describe('requeueFailedSpotifyImports', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.captureErrorMock.mockResolvedValue(undefined);
    hoisted.insertJobWithDedupMock.mockResolvedValue('job-new');
  });

  it('queues a retry for each failed onboarding import that has none', async () => {
    hoisted.limitMock
      .mockResolvedValueOnce([
        { id: 'profile-1', spotifyId: 'artist-1' },
        { id: 'profile-2', spotifyId: 'artist-2' },
      ])
      .mockResolvedValue([]);

    await expect(requeueFailedSpotifyImports()).resolves.toBe(2);

    expect(hoisted.insertJobWithDedupMock).toHaveBeenCalledTimes(2);
    expect(hoisted.insertJobWithDedupMock.mock.calls[1][0]).toMatchObject({
      jobType: 'spotify_import_retry',
      payload: { creatorProfileId: 'profile-2', spotifyArtistId: 'artist-2' },
    });
    expect(hoisted.captureErrorMock).toHaveBeenCalledWith(
      'Re-queued failed onboarding Spotify imports',
      expect.any(Error),
      { alert: 'spotify_signup_degraded', queued: 2 },
      'warning'
    );
  });

  it('still reaches a sign-up that failed in an outage over a week before deploy', () => {
    const now = new Date('2026-12-08T00:00:00Z');
    const outageSignUp = new Date('2026-11-29T03:28:00Z');

    expect(spotifyImportSweepSince(now).getTime()).toBeLessThan(
      outageSignUp.getTime()
    );
  });

  it('stays quiet when nothing failed', async () => {
    hoisted.limitMock.mockResolvedValue([]);

    await expect(requeueFailedSpotifyImports()).resolves.toBe(0);
    expect(hoisted.insertJobWithDedupMock).not.toHaveBeenCalled();
    expect(hoisted.captureErrorMock).not.toHaveBeenCalled();
  });

  it('never throws when the database is down', async () => {
    hoisted.limitMock.mockRejectedValue(new Error('db down'));

    await expect(requeueFailedSpotifyImports()).resolves.toBe(0);
    expect(hoisted.captureErrorMock).toHaveBeenCalledWith(
      'Failed onboarding Spotify import sweep failed',
      expect.any(Error)
    );
  });
});

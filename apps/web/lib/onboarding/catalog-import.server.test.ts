import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CircuitOpenError } from '@/lib/spotify/circuit-breaker';

const mocks = vi.hoisted(() => ({
  sync: vi.fn(),
  save: vi.fn(),
  locked: vi.fn(),
  enqueue: vi.fn(),
  warn: vi.fn(),
  discovery: vi.fn(),
  musicfetch: vi.fn(),
  musicfetchAllowed: vi.fn(() => true),
  track: vi.fn(),
  capture: vi.fn(),
  invalidate: vi.fn(),
  scheduleAfter: vi.fn((task: () => unknown) => {
    void task();
    return true;
  }),
  flag: vi.fn(() => true),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/auth/session', () => ({
  withDbSessionTx: (run: (tx: unknown) => unknown) =>
    run({
      select: () => ({
        from: () => ({
          where: () => ({ limit: () => ({ for: mocks.locked }) }),
        }),
      }),
    }),
}));
vi.mock('@/lib/ingestion/jobs/open-retry-job', () => ({
  enqueueOpenRetryJob: mocks.enqueue,
}));
vi.mock('@/lib/utils/logger', () => ({ logger: { warn: mocks.warn } }));
vi.mock('@/lib/db', () => ({ db: {} }));
vi.mock('@/lib/discography/spotify-import', () => ({
  syncReleasesFromSpotify: mocks.sync,
}));
vi.mock('@/lib/dsp-enrichment/jobs', () => ({
  processDspArtistDiscoveryJobStandalone: mocks.discovery,
  processMusicFetchEnrichmentJob: mocks.musicfetch,
}));
vi.mock('@/lib/music-resolver/musicfetch-gate', () => ({
  musicfetchNetworkAllowed: mocks.musicfetchAllowed,
}));
vi.mock('@/lib/server-analytics', () => ({ trackServerEvent: mocks.track }));
vi.mock('@/lib/error-tracking', () => ({ captureError: mocks.capture }));
vi.mock('@/lib/cache/releases', () => ({
  invalidateReleaseCaches: mocks.invalidate,
}));
vi.mock('@/lib/next/schedule-after', () => ({
  scheduleAfter: mocks.scheduleAfter,
}));
vi.mock('./catalog-preview.server', () => ({
  savePrivateCatalog: mocks.save,
  isValueBeforePaywallEnabled: mocks.flag,
}));

import {
  runOnboardingCatalogImport,
  scheduleOnboardingCatalogImport,
} from './catalog-import.server';

const input = {
  profileId: 'profile_1',
  spotifyArtistId: '4c9apHO3XHsvO1KyuwH0Rw',
  spotifyArtistUrl: 'https://open.spotify.com/artist/4c9apHO3XHsvO1KyuwH0Rw',
  userId: 'user_1',
};

describe('runOnboardingCatalogImport', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.flag.mockReturnValue(true);
  });

  it('imports releases with tracks, then discovers DSP links', async () => {
    mocks.sync.mockResolvedValue({
      success: true,
      imported: 22,
      updated: 0,
      failed: 0,
      total: 22,
      releases: [{}],
      errors: [],
    });

    await expect(runOnboardingCatalogImport(input)).resolves.toEqual({
      imported: 22,
      total: 22,
    });
    expect(mocks.sync).toHaveBeenCalledWith('profile_1', {
      includeTracks: true,
    });
    expect(mocks.discovery).toHaveBeenCalledWith(
      expect.objectContaining({
        creatorProfileId: 'profile_1',
        spotifyArtistId: input.spotifyArtistId,
      })
    );
    expect(mocks.musicfetch).toHaveBeenCalled();
    expect(mocks.track).toHaveBeenCalledWith(
      'releases_synced',
      expect.objectContaining({ profileId: 'profile_1', imported: 22 })
    );
  });

  it('reports an empty import instead of silently succeeding', async () => {
    mocks.sync.mockResolvedValue({
      success: false,
      imported: 0,
      updated: 0,
      failed: 0,
      total: 0,
      releases: [],
      errors: ['Spotify unavailable'],
    });

    await expect(runOnboardingCatalogImport(input)).resolves.toEqual({
      imported: 0,
      total: 0,
    });
    expect(mocks.capture).toHaveBeenCalledWith(
      'Onboarding catalog import returned no releases',
      expect.any(Error),
      expect.objectContaining({ creatorProfileId: 'profile_1' })
    );
    expect(mocks.discovery).not.toHaveBeenCalled();
  });

  it('shows the saved Spotify preview only when all releases belong to another profile', async () => {
    const album = {
      id: 'album1',
      title: 'Blue Dawn',
      releaseType: 'single',
      releaseDate: null,
      artworkUrl: null,
      spotifyUrl: 'https://open.spotify.com/album/album1',
    };
    mocks.locked.mockResolvedValue([
      {
        settings: {
          onboarding: {
            selectedSpotifyArtistId: input.spotifyArtistId,
            catalogPreview: { total: 10, releases: [album] },
          },
        },
      },
    ]);
    const skipped = {
      success: false,
      imported: 0,
      updated: 0,
      total: 10,
      failed: 0,
      sharedAlbums: 10,
      inFlightAlbums: 0,
      releases: [],
      errors: ['Skipped all 10'],
    };
    mocks.sync.mockResolvedValue(skipped);
    await runOnboardingCatalogImport(input);
    expect(mocks.save).toHaveBeenCalledWith(
      expect.anything(),
      input.profileId,
      input.spotifyArtistId,
      [album]
    );
    expect(mocks.capture).not.toHaveBeenCalled();
    expect(mocks.invalidate).toHaveBeenCalledWith(
      input.userId,
      input.profileId
    );
    mocks.sync.mockResolvedValue({
      ...skipped,
      sharedAlbums: 9,
      inFlightAlbums: 1,
    });
    await runOnboardingCatalogImport(input);
    expect(mocks.save).toHaveBeenCalledTimes(1);
    expect(mocks.capture).toHaveBeenCalledTimes(1);
  });

  it('queues one enrichment per artist and warns once for a breaker opening', async () => {
    mocks.sync.mockResolvedValue({
      success: true,
      imported: 1,
      total: 1,
      releases: [{}],
    });
    mocks.enqueue.mockResolvedValue('pending-job');
    const error = new CircuitOpenError(
      'MusicFetch circuit breaker open; retry enrichment',
      {
        state: 'OPEN',
        failures: 5,
        successes: 0,
        lastFailureTime: 42,
        lastStateChange: 42,
        totalFailures: 5,
        totalSuccesses: 0,
        requestsInWindow: 10,
      }
    );
    mocks.musicfetch.mockRejectedValueOnce(error).mockRejectedValueOnce(error);
    for (const profileId of ['profile_1', 'profile_2']) {
      await expect(
        runOnboardingCatalogImport({ ...input, profileId })
      ).resolves.toEqual({ imported: 1, total: 1 });
      expect(mocks.enqueue).toHaveBeenCalledWith({
        jobType: 'musicfetch_enrichment',
        subjectId: profileId,
        payload: {
          creatorProfileId: profileId,
          spotifyArtistId: input.spotifyArtistId,
          spotifyUrl: input.spotifyArtistUrl,
        },
      });
    }
    expect(mocks.enqueue).toHaveBeenCalledTimes(2);
    expect(mocks.warn).toHaveBeenCalledTimes(1);
    expect(mocks.warn).toHaveBeenCalledWith(
      expect.stringContaining('MusicFetch'),
      expect.objectContaining({ failureCount: 5 })
    );
    expect(mocks.capture).not.toHaveBeenCalled();
  });

  it('keeps importing releases when DSP discovery throws', async () => {
    mocks.sync.mockResolvedValue({
      success: true,
      imported: 1,
      updated: 0,
      failed: 0,
      total: 1,
      releases: [{}],
      errors: [],
    });
    mocks.discovery.mockRejectedValue(new Error('apple down'));
    await expect(runOnboardingCatalogImport(input)).resolves.toEqual({
      imported: 1,
      total: 1,
    });
    expect(mocks.musicfetch).toHaveBeenCalled();
  });
});

describe('scheduleOnboardingCatalogImport', () => {
  beforeEach(() => vi.clearAllMocks());

  it('schedules the import after the response', () => {
    mocks.flag.mockReturnValue(true);
    mocks.sync.mockResolvedValue({
      success: true,
      imported: 0,
      updated: 0,
      failed: 0,
      total: 0,
      releases: [],
      errors: [],
    });
    expect(scheduleOnboardingCatalogImport(input)).toBe(true);
    expect(mocks.scheduleAfter).toHaveBeenCalledTimes(1);
  });

  it('does nothing when the kill switch is off', () => {
    mocks.flag.mockReturnValue(false);
    expect(scheduleOnboardingCatalogImport(input)).toBe(false);
    expect(mocks.scheduleAfter).not.toHaveBeenCalled();
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => {
  const limitMock = vi.fn();
  const chain = { from: vi.fn(), where: vi.fn(), limit: limitMock };
  chain.from.mockReturnValue(chain);
  chain.where.mockReturnValue(chain);
  const setMock = vi.fn();
  const updateWhereMock = vi.fn();
  const returningMock = vi.fn();
  setMock.mockReturnValue({ where: updateWhereMock });
  return {
    limitMock,
    selectMock: vi.fn(() => chain),
    setMock,
    updateWhereMock,
    returningMock,
    updateMock: vi.fn(() => ({ set: setMock })),
    syncReleasesFromSpotifyMock: vi.fn(),
    enrichProfileFromDspMock: vi.fn(),
    enqueueDspArtistDiscoveryJobMock: vi.fn(),
    enqueueMusicFetchEnrichmentJobMock: vi.fn(),
    captureErrorMock: vi.fn(),
  };
});

vi.mock('@/lib/db', () => ({
  db: { select: hoisted.selectMock, update: hoisted.updateMock },
}));
vi.mock('@/lib/db/schema/profiles', () => ({
  creatorProfiles: { id: 'id', settings: 'settings', spotifyId: 'spotifyId' },
}));
vi.mock('@/lib/discography/spotify-import', () => ({
  syncReleasesFromSpotify: hoisted.syncReleasesFromSpotifyMock,
}));
vi.mock('@/lib/dsp-enrichment/jobs', () => ({
  enrichProfileFromDsp: hoisted.enrichProfileFromDspMock,
}));
vi.mock('@/lib/ingestion/jobs', () => ({
  enqueueDspArtistDiscoveryJob: hoisted.enqueueDspArtistDiscoveryJobMock,
  enqueueMusicFetchEnrichmentJob: hoisted.enqueueMusicFetchEnrichmentJobMock,
}));
vi.mock('@/lib/error-tracking', () => ({
  captureError: hoisted.captureErrorMock,
}));

import { processSpotifyImportRetryJob } from '@/lib/ingestion/jobs/spotify-import-retry';

const payload = { creatorProfileId: 'profile-1', spotifyArtistId: 'artist-1' };
const failedImport = {
  success: false,
  imported: 0,
  updated: 0,
  failed: 0,
  total: 0,
  releases: [],
  errors: ['Import failed: Spotify API error: 403'],
};

describe('processSpotifyImportRetryJob', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.limitMock.mockResolvedValue([
      { spotifyId: 'artist-1', settings: { spotifyImportStatus: 'failed' } },
    ]);
    hoisted.updateWhereMock.mockReturnValue({
      returning: hoisted.returningMock,
    });
    hoisted.returningMock.mockResolvedValue([{ id: 'profile-1' }]);
    hoisted.enrichProfileFromDspMock.mockResolvedValue({});
    hoisted.enqueueDspArtistDiscoveryJobMock.mockResolvedValue('job-d');
    hoisted.enqueueMusicFetchEnrichmentJobMock.mockResolvedValue('job-m');
    hoisted.captureErrorMock.mockResolvedValue(undefined);
  });

  it('throws while Spotify still fails, so the queue retries it', async () => {
    hoisted.syncReleasesFromSpotifyMock.mockResolvedValue(failedImport);

    await expect(processSpotifyImportRetryJob(payload)).rejects.toThrow(
      /Spotify import still failing: Import failed: Spotify API error: 403/
    );
    expect(hoisted.updateMock).not.toHaveBeenCalled();
  });

  it('marks the import complete and runs the enrichment follow-ups once Spotify answers', async () => {
    hoisted.syncReleasesFromSpotifyMock.mockResolvedValue({
      ...failedImport,
      success: true,
      imported: 3,
      total: 3,
      errors: [],
    });

    await expect(processSpotifyImportRetryJob(payload)).resolves.toEqual({
      creatorProfileId: 'profile-1',
      outcome: 'imported',
      imported: 3,
    });
    expect(hoisted.setMock).toHaveBeenCalledTimes(1);
    expect(hoisted.enrichProfileFromDspMock).toHaveBeenCalledWith(
      'profile-1',
      'spotify'
    );
    expect(hoisted.enqueueDspArtistDiscoveryJobMock).toHaveBeenCalledWith({
      creatorProfileId: 'profile-1',
      spotifyArtistId: 'artist-1',
    });
    expect(hoisted.enqueueMusicFetchEnrichmentJobMock).toHaveBeenCalledWith({
      creatorProfileId: 'profile-1',
      spotifyUrl: 'https://open.spotify.com/artist/artist-1',
    });
  });

  it('keeps the import result when a follow-up fails', async () => {
    hoisted.syncReleasesFromSpotifyMock.mockResolvedValue({
      ...failedImport,
      imported: 1,
    });
    hoisted.enrichProfileFromDspMock.mockRejectedValue(new Error('403'));

    await expect(processSpotifyImportRetryJob(payload)).resolves.toMatchObject({
      outcome: 'imported',
    });
    expect(hoisted.captureErrorMock).toHaveBeenCalledWith(
      'Follow-up after Spotify import retry failed',
      expect.any(Error),
      expect.objectContaining({ creatorProfileId: 'profile-1' })
    );
  });

  it('does not run follow-ups after the profile changed while Spotify was answering', async () => {
    hoisted.syncReleasesFromSpotifyMock.mockResolvedValue({
      ...failedImport,
      success: true,
      imported: 3,
    });
    hoisted.returningMock.mockResolvedValueOnce([]);
    await expect(processSpotifyImportRetryJob(payload)).resolves.toMatchObject({
      outcome: 'skipped',
    });
    expect(hoisted.enrichProfileFromDspMock).not.toHaveBeenCalled();
    expect(hoisted.enqueueDspArtistDiscoveryJobMock).not.toHaveBeenCalled();
  });

  it.each([
    ['the artist changed', { spotifyId: 'artist-2', settings: {} }],
    [
      'a later sync already worked',
      { spotifyId: 'artist-1', settings: { spotifyImportStatus: 'complete' } },
    ],
  ])('skips without calling Spotify when %s', async (_label, row) => {
    hoisted.limitMock.mockResolvedValue([row]);

    await expect(processSpotifyImportRetryJob(payload)).resolves.toMatchObject({
      outcome: 'skipped',
    });
    expect(hoisted.syncReleasesFromSpotifyMock).not.toHaveBeenCalled();
  });

  it('skips when the profile is gone', async () => {
    hoisted.limitMock.mockResolvedValue([]);
    await expect(processSpotifyImportRetryJob(payload)).resolves.toMatchObject({
      outcome: 'skipped',
    });
  });

  it('rejects a malformed payload', async () => {
    await expect(
      processSpotifyImportRetryJob({ creatorProfileId: 'profile-1' })
    ).rejects.toThrow();
  });
});

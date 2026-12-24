import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const releaseTrackRows = vi.fn();
const orderBy = vi.fn(async () => releaseTrackRows());
const chain = {
  from: () => chain,
  innerJoin: () => chain,
  where: () => chain,
  orderBy,
};

vi.mock('@/lib/db', () => ({
  db: { select: () => chain },
}));

const mockGetTracksForRelease = vi.fn();
const mockUpdateRecordingLyrics = vi.fn();
const mockUpdateTrackLyrics = vi.fn();

vi.mock('@/lib/discography/queries', () => ({
  getTracksForRelease: (...args: unknown[]) => mockGetTracksForRelease(...args),
  updateRecordingLyrics: (...args: unknown[]) =>
    mockUpdateRecordingLyrics(...args),
  updateTrackLyrics: (...args: unknown[]) => mockUpdateTrackLyrics(...args),
}));

import {
  getDiscoveryTracksForRelease,
  saveDiscoveryTrackLyrics,
} from '@/lib/discography/discovery-tracks';

describe('getDiscoveryTracksForRelease', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    releaseTrackRows.mockReturnValue([]);
    mockGetTracksForRelease.mockResolvedValue([]);
  });

  it('reads release tracks on recordings for a release imported after legacy tracks stopped (JOV-18073)', async () => {
    releaseTrackRows.mockReturnValue([
      {
        id: 'release-track-1',
        recordingId: 'recording-1',
        creatorProfileId: 'profile-1',
        title: "Don't Let Go",
        isrc: 'QZ5FN1740492',
      },
    ]);
    await expect(getDiscoveryTracksForRelease('release-1')).resolves.toEqual([
      {
        id: 'release-track-1',
        creatorProfileId: 'profile-1',
        title: "Don't Let Go",
        isrc: 'QZ5FN1740492',
        lyricsTarget: { kind: 'recording', recordingId: 'recording-1' },
      },
    ]);
    expect(mockGetTracksForRelease).not.toHaveBeenCalled();
  });

  it('falls back to legacy track rows when the release has no release tracks', async () => {
    mockGetTracksForRelease.mockResolvedValue([
      {
        id: 'legacy-1',
        creatorProfileId: 'profile-1',
        title: 'Never Say A Word',
        isrc: 'QM4TX2430739',
      },
    ]);
    await expect(getDiscoveryTracksForRelease('release-1')).resolves.toEqual([
      {
        id: 'legacy-1',
        creatorProfileId: 'profile-1',
        title: 'Never Say A Word',
        isrc: 'QM4TX2430739',
        lyricsTarget: { kind: 'legacy_track', trackId: 'legacy-1' },
      },
    ]);
  });

  it('returns no tracks when neither model has any', async () => {
    await expect(getDiscoveryTracksForRelease('release-1')).resolves.toEqual(
      []
    );
  });
});

describe('saveDiscoveryTrackLyrics', () => {
  beforeEach(() => vi.clearAllMocks());

  it('writes lyrics to the recording for a release track', async () => {
    await saveDiscoveryTrackLyrics(
      {
        id: 'release-track-1',
        creatorProfileId: 'profile-1',
        title: 'Song',
        isrc: null,
        lyricsTarget: { kind: 'recording', recordingId: 'recording-1' },
      },
      'la la'
    );
    expect(mockUpdateRecordingLyrics).toHaveBeenCalledWith(
      'recording-1',
      'la la'
    );
    expect(mockUpdateTrackLyrics).not.toHaveBeenCalled();
  });

  it('writes lyrics to the legacy track row for a legacy track', async () => {
    await saveDiscoveryTrackLyrics(
      {
        id: 'legacy-1',
        creatorProfileId: 'profile-1',
        title: 'Song',
        isrc: null,
        lyricsTarget: { kind: 'legacy_track', trackId: 'legacy-1' },
      },
      'la la'
    );
    expect(mockUpdateTrackLyrics).toHaveBeenCalledWith('legacy-1', 'la la');
    expect(mockUpdateRecordingLyrics).not.toHaveBeenCalled();
  });
});

import { expect, it, vi } from 'vitest';
import type { InHouseSources } from './in-house';
import { resolveSmartLinkCreation } from './smart-link';

vi.mock('server-only', () => ({}));

it('reports an in-house provider outage as retryable instead of not found', async () => {
  const url = 'https://open.spotify.com/track/4bc0TJNIiGEJjFYDwHuOjX';
  const trackByUrl = vi
    .fn()
    .mockRejectedValueOnce(new Error('Spotify unavailable'));
  const sources: InHouseSources = {
    trackByUrl,
    trackByIsrc: async () => [],
    searchTracks: async () => [],
    albumByUpc: async () => null,
    albumByUrl: async () => null,
    searchAlbums: async () => [],
    artistCandidates: async () => [],
    artistByUrl: async () => [],
    artistByMbid: async () => null,
    urlRelsForIsrc: async () => [],
  };

  await expect(
    resolveSmartLinkCreation({ source: 'track_url', url }, sources)
  ).resolves.toEqual({ status: 'upstream_failure', retryable: true });
  expect(trackByUrl).toHaveBeenCalledTimes(1);
});

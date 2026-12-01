import { afterEach, expect, it, vi } from 'vitest';
import { fetchAlbumArtManifest, fetchCandidateBuffer } from './storage';
import type { AlbumArtCandidate } from './types';

vi.mock('@/lib/blob-config', () => ({
  isBlobStorageConfigured: () => false,
}));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('bounds manifest and artwork fetches to ten seconds each', async () => {
  const candidate: AlbumArtCandidate = {
    id: 'candidate',
    generationId: 'generation',
    styleId: 'chrome_noir',
    styleLabel: 'Chrome Noir',
    previewUrl: 'https://example.com/preview.jpg',
    fullResUrl: 'https://example.com/artwork.jpg',
    generatedAt: '2026-12-01T00:00:00Z',
    provider: 'xai',
    model: 'test',
    releaseTitle: 'Release',
    artistName: 'Artist',
    prompt: null,
  };
  const manifest = { candidates: [candidate] };
  const manifestSignal = new AbortController().signal;
  const imageSignal = new AbortController().signal;
  const timeout = vi
    .spyOn(AbortSignal, 'timeout')
    .mockReturnValueOnce(manifestSignal)
    .mockReturnValueOnce(imageSignal);
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json(manifest))
    .mockResolvedValueOnce(new Response(new Uint8Array([1, 2])));
  vi.stubGlobal('fetch', fetch);

  expect(
    await fetchAlbumArtManifest({
      profileId: 'artist',
      generationId: 'generation',
    })
  ).toEqual(manifest);
  expect(await fetchCandidateBuffer(candidate)).toEqual(Buffer.from([1, 2]));
  expect(timeout.mock.calls).toEqual([[10_000], [10_000]]);
  expect(fetch.mock.calls).toEqual([
    [
      'https://blob.vercel-storage.com/artwork/generated/artist/generation/manifest.json',
      { cache: 'no-store', signal: manifestSignal },
    ],
    [candidate.fullResUrl, { cache: 'no-store', signal: imageSignal }],
  ]);
});

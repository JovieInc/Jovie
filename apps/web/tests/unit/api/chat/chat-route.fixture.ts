import { vi } from 'vitest';

export const PROFILE_ID = '550e8400-e29b-41d4-a716-446655440000';

export const ARTIST_CONTEXT = {
  displayName: 'Aurora',
  username: 'aurora',
  bio: null,
  genres: [],
  spotifyFollowers: 1,
  spotifyPopularity: 1,
  profileViews: 1,
  hasSocialLinks: false,
  hasMusicLinks: false,
  tippingStats: {
    tipClicks: 0,
    tipsSubmitted: 0,
    totalReceivedCents: 0,
    monthReceivedCents: 0,
  },
};

export function chatRequest(body: Record<string, unknown>) {
  return new Request('http://localhost:3000/api/chat', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost:3000',
    },
    body: JSON.stringify(body),
  });
}

export function userMessages(text: string) {
  return [{ id: 'm1', role: 'user', parts: [{ type: 'text', text }] }];
}

export function validBody(overrides: Record<string, unknown> = {}) {
  return {
    messages: [
      { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'hello' }] },
    ],
    profileId: PROFILE_ID,
    ...overrides,
  };
}

export async function mockBioCatalog() {
  const { fetchReleaseCatalogForChat } = await import('@/lib/chat/releases');
  const { buildArtistBioDraft } = await import('@/lib/ai/artist-bio-writer');
  vi.mocked(buildArtistBioDraft).mockImplementationOnce(
    (
      await vi.importActual<typeof import('@/lib/ai/artist-bio-writer')>(
        '@/lib/ai/artist-bio-writer'
      )
    ).buildArtistBioDraft
  );
  vi.mocked(fetchReleaseCatalogForChat).mockResolvedValueOnce({
    status: 'ok',
    total: 1,
    releases: [
      {
        id: 'release',
        title: 'Synthetic Sunrise',
        releaseType: 'single',
        releaseDate: null,
        artworkUrl: null,
        spotifyPopularity: 87,
        totalTracks: 1,
        canvasStatus: 'not_set',
        metadata: null,
      },
    ],
  });
  return vi.mocked(buildArtistBioDraft);
}

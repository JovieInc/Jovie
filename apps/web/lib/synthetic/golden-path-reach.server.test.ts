import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildConfirmSpotifyArtistOutput,
  createOnboardingTurnState,
} from '@/lib/chat/tools/onboarding-tool-impls';
import { getSpotifyArtist } from '@/lib/spotify';
import { confirmedArtistMetrics } from './golden-path-reach.server';
import { SHARED_E2E_ARTIST_POOL } from './prodcert-artist-fixture';

const { passage, requestHeaders } = vi.hoisted(() => ({
  passage: vi.fn(),
  requestHeaders: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ headers: requestHeaders }));
vi.mock('./passage-token.server', () => ({
  resolveSyntheticPassageToken: passage,
}));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});
describe('Golden Path approval reach', () => {
  const id = SHARED_E2E_ARTIST_POOL[0]!.spotifyId;
  const high = { spotifyFollowers: 75_000, source: 'tool_output' };
  const real = { spotifyFollowers: 420, source: 'spotify_api' };
  it('preserves production and non-fixture Spotify data even with CI markers', async () => {
    vi.stubEnv('VERCEL_ENV', 'production')
      .stubEnv('CI', 'true')
      .stubEnv('E2E_TEST_MODE', '1');
    expect(await confirmedArtistMetrics(id, 420)).toMatchObject(real);
    vi.stubEnv('VERCEL_ENV', 'preview');
    expect(await confirmedArtistMetrics('unrelated', 420)).toMatchObject(real);
    expect(requestHeaders).not.toHaveBeenCalled();
  });
  it('selects the high reach input only in the controlled local journey', async () => {
    vi.stubEnv('VERCEL_ENV', 'development')
      .stubEnv('CI', 'true')
      .stubEnv('E2E_TEST_MODE', '1');
    requestHeaders
      .mockResolvedValueOnce(new Headers())
      .mockResolvedValueOnce(new Headers({ 'x-jovie-e2e-llm-failure': '1' }));
    expect(await confirmedArtistMetrics(id, 420)).toMatchObject(real);
    expect(await confirmedArtistMetrics(id, 420)).toMatchObject(high);
  });
  it('requires a verified Golden Path grant in Preview for either artist', async () => {
    vi.stubEnv('VERCEL_ENV', 'preview');
    const h = new Headers();
    requestHeaders.mockResolvedValue(h);
    passage
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ claims: { run: 'other' } })
      .mockResolvedValue({ claims: { run: 'golden-path-17-1' } });
    expect(await confirmedArtistMetrics(id, 420)).toMatchObject(real);
    expect(await confirmedArtistMetrics(id, 420)).toMatchObject(real);
    for (const artist of SHARED_E2E_ARTIST_POOL)
      expect(await confirmedArtistMetrics(artist.spotifyId, 420)).toMatchObject(
        high
      );
    expect(passage).toHaveBeenCalledWith(h, 'onboarding_chat', {
      consume: false,
    });
  });
});

vi.mock('@/lib/spotify', () => ({
  getSpotifyArtist: vi.fn(),
  buildSpotifyArtistUrl: (id: string) =>
    'https://open.spotify.com/artist/' + id,
}));
vi.mock('@/lib/onboarding/catalog-preview.server', () => ({
  fetchOnboardingCatalogPreview: async () => null,
}));

it('sets the approval reach on the confirmed test artist without claiming Spotify verified the count', async () => {
  vi.stubEnv('VERCEL_ENV', 'development')
    .stubEnv('CI', 'true')
    .stubEnv('E2E_TEST_MODE', '1');
  requestHeaders.mockResolvedValue(
    new Headers({ 'x-jovie-e2e-llm-failure': '1' })
  );
  const { spotifyId: id, name } = SHARED_E2E_ARTIST_POOL[0]!;
  vi.mocked(getSpotifyArtist).mockResolvedValueOnce({
    id,
    name,
    followers: { total: 420 },
    images: [],
    popularity: 20,
    genres: [],
  });
  const state = createOnboardingTurnState({
    sessionId: 'approval',
    turnCount: 1,
  });
  const result = await buildConfirmSpotifyArtistOutput(id, state);
  expect(result.artist).toMatchObject({ id, name, followers: 75_000 });
  expect(state.spotifyFollowers).toBe(75_000);
  expect(result.enrichedFacts[0]).toMatchObject({ verification: 'unverified' });
});

import 'server-only';
import { headers } from 'next/headers';
import { normalizeArtistMetrics } from '@/lib/onboarding/canonical-metrics';
import { SHARED_E2E_ARTIST_POOL } from './prodcert-artist-fixture';

// Only the follower input is synthetic. Leave the actual Spotify match,
// catalog, claim policy, ownership and payment checks on their ordinary paths.
async function isApprovalFixture(id: string) {
  const target = process.env.VERCEL_ENV;
  if (target !== 'development' && target !== 'preview') return false;
  if (!SHARED_E2E_ARTIST_POOL.some(artist => artist.spotifyId === id))
    return false;
  if (target === 'development') {
    return (
      process.env.CI === 'true' &&
      process.env.E2E_TEST_MODE === '1' &&
      (await headers()).get('x-jovie-e2e-llm-failure') === '1'
    );
  }
  // The anonymous handler owns token consumption. Only inspect the signed
  // run scope here, after the handler admitted this request.
  const { resolveSyntheticPassageToken } = await import(
    './passage-token.server'
  );
  const grant = await resolveSyntheticPassageToken(
    await headers(),
    'onboarding_chat',
    { consume: false }
  );
  return grant?.claims.run.startsWith('golden-path-') === true;
}

export async function confirmedArtistMetrics(
  id: string,
  followers: number | null | undefined
) {
  return (await isApprovalFixture(id))
    ? normalizeArtistMetrics({ followers: 75_000 }, { source: 'tool_output' })
    : normalizeArtistMetrics({ followers }, { source: 'spotify_api' });
}

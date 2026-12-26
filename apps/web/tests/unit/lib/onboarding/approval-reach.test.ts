import { afterEach, expect, it, vi } from 'vitest';
import { deriveClaimedOnboardingStateFromMessageRows } from '@/lib/onboarding/claimed-state';
import { resolveSignupArtist } from '@/lib/onboarding/signup-artist.server';

vi.mock('@/lib/synthetic/prodcert-artist-fixture', async actual => ({
  ...(await actual<typeof import('@/lib/synthetic/prodcert-artist-fixture')>()),
  SHARED_E2E_ARTIST_POOL: [{ spotifyId: 'invented' }],
}));
vi.mock('@/lib/claim/claim-verification.server', () => ({
  lookupArtistReach: async () => ({ followers: 420, name: 'Invented Moon' }),
}));
afterEach(() => {
  vi.unstubAllEnvs();
});

it.each([
  ['development', 'invented', 'tool_output', 75000, 75000],
  ['preview', 'invented', 'tool_output', 75000, 75000],
  ['production', 'invented', 'tool_output', 75000, 420],
  ['preview', 'other', 'tool_output', 75000, 420],
  ['preview', 'invented', 'spotify_api', 75000, 420],
  ['preview', 'invented', 'tool_output', 75001, 420],
] as const)(
  'checks the server confirmation in %s for %s from %s at %i',
  async (target, id, source, spotifyFollowers, expected) => {
    vi.stubEnv('VERCEL_ENV', target);
    vi.stubEnv('CI', 'true');
    vi.stubEnv('E2E_TEST_MODE', '1');
    const state = deriveClaimedOnboardingStateFromMessageRows([
      {
        toolCalls: [
          {
            schemaVersion: 2,
            toolCallId: 'fixture',
            toolName: 'confirmSpotifyArtist',
            state: 'succeeded',
            input: {},
            output: {
              action: 'spotify_artist_confirmed',
              spotifyArtistId: id,
              metrics: { source, spotifyFollowers },
              artist: { id, name: 'Invented Moon', followers: 75000 },
            },
            uiHint: 'artifact',
          },
        ],
      },
    ]);
    const result = await resolveSignupArtist(state);
    expect(result.verification?.reach).toBe(expected);
    expect(result.state.artist).toBeNull();
  }
);

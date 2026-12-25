import type { OnboardingTurnState } from './onboarding-tool-impls';

/**
 * The visitor turned the artist down, so nothing about it may reach the
 * ownership check, the access decision or the claim (JOV-17962).
 */
export function forgetSpotifyArtist(state: OnboardingTurnState): void {
  state.spotifyArtistId = null;
  state.spotifyArtistName = null;
  state.spotifyImageUrl = null;
  state.spotifyGenres = [];
  state.spotifyPopularity = null;
  state.spotifyFollowers = null;
  state.artistMetrics = null;
  state.catalogPreview = null;
}

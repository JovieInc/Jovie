import { formatPromptDate } from '@/lib/chat/discography-prompt';

interface ArtistContextSpotify {
  readonly spotifyConnected?: boolean;
  readonly spotifyUrl?: string | null;
  readonly spotifyFollowers: number | null;
  readonly spotifyPopularity: number | null;
  /** Last successful catalog sync from Spotify; absent when never recorded. */
  readonly spotifyReleaseSyncedAt?: Date | null;
}

/**
 * Connection state is its own fact: a null follower count is not "Not connected",
 * and a connection is not proof that anything was checked recently.
 */
export function spotifyConnectionLine(context: ArtistContextSpotify): string {
  const connected =
    context.spotifyConnected ||
    Boolean(context.spotifyUrl) ||
    context.spotifyFollowers !== null ||
    context.spotifyPopularity !== null;
  if (!connected) return 'Not connected';
  const link = context.spotifyUrl ? ` (${context.spotifyUrl})` : '';
  const checked = context.spotifyReleaseSyncedAt
    ? formatPromptDate(context.spotifyReleaseSyncedAt)
    : 'unknown';
  return `Connected${link}. Last checked: ${checked}`;
}

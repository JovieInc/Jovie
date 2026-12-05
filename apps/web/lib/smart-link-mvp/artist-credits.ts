import type { SmartLinkArtistCreditRow } from '@/lib/db/schema/smart-links';

/** Spotify recording, release or artist behind one free Jovie link. */
export interface SpotifyEntityRef {
  readonly type: 'track' | 'album' | 'artist';
  readonly id: string;
}

/** A credit failed to resolve; the next view after this window retries. */
export const ARTIST_CREDIT_RETRY_MS = 60 * 60 * 1000;

/** More credits than this are dropped, like the collaborator reconciler. */
export const MAX_SMART_LINK_ARTIST_CREDITS = 8;

const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/;
const SPOTIFY_ENTITY_TYPES: ReadonlySet<string> = new Set([
  'track',
  'album',
  'artist',
]);

export function spotifyEntityFromUrl(url: string): SpotifyEntityRef | null {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' || parsed.host !== 'open.spotify.com') {
    return null;
  }
  const segments = parsed.pathname.split('/').filter(Boolean);
  // Localized links carry one leading `intl-xx` segment.
  if (segments[0]?.startsWith('intl-')) segments.shift();
  const [type, id] = segments;
  if (!type || !id || !SPOTIFY_ENTITY_TYPES.has(type) || !SPOTIFY_ID.test(id)) {
    return null;
  }
  return { type: type as SpotifyEntityRef['type'], id };
}

/** The stored Spotify destination, if the link has one. */
export function spotifyEntityForLink(
  providers: ReadonlyArray<{ readonly key: string; readonly url: string }>
): SpotifyEntityRef | null {
  for (const provider of providers) {
    if (provider.key !== 'spotify') continue;
    const ref = spotifyEntityFromUrl(provider.url);
    if (ref) return ref;
  }
  return null;
}

/**
 * Keep credit order, drop malformed and repeated IDs. Names come from Spotify
 * and are trimmed; an empty name drops the credit.
 */
export function normalizeArtistCredits(
  artists: ReadonlyArray<{ readonly id?: unknown; readonly name?: unknown }>
): SmartLinkArtistCreditRow[] {
  const seen = new Set<string>();
  const credits: SmartLinkArtistCreditRow[] = [];
  for (const artist of artists) {
    const id = typeof artist.id === 'string' ? artist.id : '';
    const name = typeof artist.name === 'string' ? artist.name.trim() : '';
    if (!SPOTIFY_ID.test(id) || !name || seen.has(id)) continue;
    seen.add(id);
    credits.push({ name, spotifyId: id });
    if (credits.length >= MAX_SMART_LINK_ARTIST_CREDITS) break;
  }
  return credits;
}

/**
 * True when credits were never read, or when the last pass left something
 * unfinished (no credits, or a credit without a public profile) and the retry
 * window has passed. Profile creation is idempotent, so a retry is safe.
 */
export function shouldRefreshArtistCredits(
  link: {
    readonly artistCredits: readonly SmartLinkArtistCreditRow[] | null;
    readonly artistCreditsCheckedAt: Date | null;
  },
  linkedCreditCount: number,
  now: number
): boolean {
  if (link.artistCredits === null || !link.artistCreditsCheckedAt) return true;
  const finished =
    link.artistCredits.length > 0 &&
    linkedCreditCount >= link.artistCredits.length;
  if (finished) return false;
  return now - link.artistCreditsCheckedAt.getTime() >= ARTIST_CREDIT_RETRY_MS;
}

export interface SmartLinkBylineArtist {
  readonly name: string;
  readonly handle: string | null;
}

/**
 * Credits in order, each with its public profile handle when one exists.
 * Without credits the stored display name stays plain text.
 */
export function bylineForLink(
  credits: readonly SmartLinkArtistCreditRow[] | null,
  handlesBySpotifyId: ReadonlyMap<string, string>,
  fallbackName: string | null
): SmartLinkBylineArtist[] {
  if (credits && credits.length > 0) {
    return credits.map(credit => ({
      name: credit.name,
      handle: handlesBySpotifyId.get(credit.spotifyId) ?? null,
    }));
  }
  const name = fallbackName?.trim();
  return name ? [{ name, handle: null }] : [];
}

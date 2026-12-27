/**
 * Fail when a resolved answer lost MusicBrainz without saying so.
 * A url-rel, a recording id, or `degraded` is an honest answer. Deezer and
 * Spotify alone, with mbid null and no degraded entry, is the silent drop.
 */

const REASONS = new Set(['unavailable', 'timeout', 'rate_limited', 'stale']);

export function musicBrainzSilentDrop(body) {
  if (!body || typeof body !== 'object' || body.status !== 'resolved') {
    return null;
  }
  const links = Array.isArray(body.links) ? body.links : [];
  const hasUrlRel = links.some(
    link => link && link.provenance === 'musicbrainz_url_rel'
  );
  const hasMbid = typeof body.mbid === 'string' && body.mbid.length > 0;
  const signaled = (Array.isArray(body.degraded) ? body.degraded : []).some(
    item => item && item.source === 'musicbrainz' && REASONS.has(item.reason)
  );
  if (hasUrlRel || hasMbid || signaled) return null;
  return 'musicbrainz-silent-drop';
}

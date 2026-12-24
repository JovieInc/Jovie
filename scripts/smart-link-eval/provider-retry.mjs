/**
 * Shared refusal policy for the smart link recorder (JOV-18005).
 *
 * A MusicBrainz 503 or 429 is a throttle, not a catalog answer. The corpus
 * builder and the live recorder retry until they have a real response, and
 * never write the refusal. The offline eval fails if a committed recording
 * still contains one.
 */

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const REFUSAL_STATUSES = Object.freeze([503, 429]);
export const MAX_REFUSAL_ATTEMPTS = 6;

export function isProviderRefusal(status) {
  return REFUSAL_STATUSES.includes(status);
}

/** Backoff for a refused request: the provider's Retry-After, else 2^n s, capped at 30 s. */
export function retryDelayMs(attempt, retryAfter) {
  const told = Number(retryAfter);
  const backoff = Math.min(30_000, 1000 * 2 ** attempt);
  return Number.isFinite(told) && told > 0
    ? Math.min(60_000, Math.max(told * 1000, backoff))
    : backoff;
}

export function isRefusalError(error) {
  return /kept refusing \(429\/503\)/.test(String(error?.message ?? error));
}

export function isMusicBrainzRefusal(key, entry) {
  return (
    String(key).includes('musicbrainz.org') && isProviderRefusal(entry?.status)
  );
}

/** Keys whose recorded MusicBrainz response is a throttle, not an answer. */
export function musicBrainzRefusals(responses) {
  return Object.entries(responses ?? {})
    .filter(([key, entry]) => isMusicBrainzRefusal(key, entry))
    .map(([key]) => key);
}

export function withoutMusicBrainzRefusals(responses) {
  return Object.fromEntries(
    Object.entries(responses ?? {}).filter(
      ([key, entry]) => !isMusicBrainzRefusal(key, entry)
    )
  );
}

/** The artist lookup the resolver uses for a published name alias. */
export function isArtistAliasRequest(key) {
  return (
    String(key).includes('/ws/2/artist/') && String(key).includes('inc=aliases')
  );
}

function aliasBodyComplete(entry) {
  const aliases = entry?.body?.aliases;
  if (!Array.isArray(aliases) || aliases.length === 0) return false;
  return aliases.every(
    alias =>
      alias &&
      typeof alias.name === 'string' &&
      alias.name.trim() &&
      typeof alias.type === 'string' &&
      alias.type.trim()
  );
}

/**
 * A stored artist-alias answer that dropped the alias name or type. The
 * engine cannot match on id and name alone, so that body is not a recording.
 */
export function incompleteAliasRecordings(responses) {
  return Object.entries(responses ?? {})
    .filter(
      ([key, entry]) =>
        isArtistAliasRequest(key) &&
        entry?.status === 200 &&
        !aliasBodyComplete(entry)
    )
    .map(([key]) => key);
}

/** Alias URLs the engine requested that the recording does not store in full. */
export function omittedAliasLookups(requests, responses) {
  return [...new Set((requests ?? []).filter(isArtistAliasRequest))].filter(
    key => {
      const entry = responses?.[key];
      return !entry || entry.status !== 200 || !aliasBodyComplete(entry);
    }
  );
}

function baseAliasRequests(results) {
  return (results ?? [])
    .filter(row => !row.scenario || row.scenario === 'base')
    .flatMap(row => row.requests ?? []);
}

/** Offline gate: a committed refusal or stripped alias is not an answer. */
export function recordingRegressions(recordings) {
  const refused = musicBrainzRefusals(recordings);
  const incomplete = incompleteAliasRecordings(recordings);
  const issues = [];
  if (refused.length > 0) {
    issues.push(
      `recordings contain ${refused.length} MusicBrainz 503/429 responses; re-record before scoring (${refused.slice(0, 3).join(', ')})`
    );
  }
  if (incomplete.length > 0) {
    issues.push(
      `recordings store ${incomplete.length} artist-alias responses without alias name and type (${incomplete.slice(0, 3).join(', ')})`
    );
  }
  return issues;
}

/** Why a live recording must not be written, or null when it is complete. */
export function liveRecordingRefusal(recorded, merged, replayResults) {
  const freshRefusals = musicBrainzRefusals(recorded);
  if (freshRefusals.length > 0) {
    return `refusing to record ${freshRefusals.length} MusicBrainz 503/429 responses: ${freshRefusals.slice(0, 8).join(', ')}`;
  }
  const stripped = incompleteAliasRecordings(recorded);
  if (stripped.length > 0) {
    return `refusing to record ${stripped.length} artist-alias responses without alias name and type: ${stripped.slice(0, 8).join(', ')}`;
  }
  const omitted = omittedAliasLookups(baseAliasRequests(replayResults), merged);
  if (omitted.length > 0) {
    return `refusing to record: the engine requests an artist-alias URL the recording omits: ${omitted.slice(0, 8).join(', ')}`;
  }
  return null;
}

function runningAsCli() {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return import.meta.url === pathToFileURL(entry).href;
  } catch {
    return false;
  }
}

if (runningAsCli() && process.argv.includes('--check-recordings')) {
  const file = new URL('./fixtures/recordings.json', import.meta.url);
  const body = JSON.parse(readFileSync(file, 'utf8'));
  const refused = musicBrainzRefusals(body.responses);
  const incomplete = incompleteAliasRecordings(body.responses);
  if (refused.length || incomplete.length) {
    if (refused.length) {
      console.error(`MusicBrainz refusals recorded (${refused.length}):`);
      console.error(refused.join('\n'));
    }
    if (incomplete.length) {
      console.error(
        `Artist-alias recordings missing alias name and type (${incomplete.length}):`
      );
      console.error(incomplete.join('\n'));
    }
    process.exit(1);
  }
  console.log('MusicBrainz 503s in recordings: 0');
  console.log('Incomplete artist-alias recordings: 0');
}

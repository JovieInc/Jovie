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

/**
 * Minimum gap between requests to one host. Deezer's published quota is 50
 * requests per 5 seconds; 150 ms serialized is 33 per window, and the pacer
 * also caps Deezer at 45 so a burst cannot spend the window.
 */
export const HOST_SPACING_MS = Object.freeze({
  'musicbrainz.org': 1100,
  'api.deezer.com': 150,
  'itunes.apple.com': 3100,
});

export const DEEZER_QUOTA_LIMIT = 45;
export const DEEZER_QUOTA_WINDOW_MS = 5_000;

export function isProviderRefusal(status) {
  return REFUSAL_STATUSES.includes(status);
}

/** Deezer's quota envelope: HTTP 200, error code 4, no Retry-After. */
export function deezerErrorCode(body) {
  const error = body && typeof body === 'object' ? body.error : undefined;
  const code = error && typeof error === 'object' ? error.code : undefined;
  return typeof code === 'number' ? code : null;
}

export function isDeezerQuota(body) {
  return deezerErrorCode(body) === 4;
}

/**
 * A Deezer 403 is an edge refusal, not the quota envelope and not a catalog
 * answer. Code 4 is the quota, whatever the HTTP status.
 */
export function isDeezerRefusal(status, body) {
  return status === 403 || isDeezerQuota(body);
}

export function deezerRefusalDetail(url, status, headers, text) {
  const read = name => headers?.get?.(name) ?? '';
  const sample = String(text ?? '')
    .replace(/\s+/g, ' ')
    .slice(0, 240);
  return `deezer refusal ${status} ${url} content-type=${read('content-type') || '-'} server=${read('server') || '-'} retry-after=${read('retry-after') || '-'} body=${sample}`;
}

/** Keys whose recorded Deezer response is a throttle or an edge block. */
export function deezerRefusals(responses) {
  return Object.entries(responses ?? {})
    .filter(([key, entry]) => {
      if (!String(key).includes('api.deezer.com')) return false;
      return entry?.status === 403 || isDeezerQuota(entry?.body);
    })
    .map(([key]) => key);
}

/**
 * One in-flight request per host. Concurrent callers used to read the same
 * last-call time and fire together, which is how a burst spends Deezer's
 * 50-per-5-seconds window.
 */
export function createHostPacer(options = {}) {
  const spacing = options.spacing ?? HOST_SPACING_MS;
  const fallback = options.fallbackSpacing ?? 0;
  const clock = options.now ?? Date.now;
  const wait =
    options.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)));
  const limit = options.deezerLimit ?? DEEZER_QUOTA_LIMIT;
  const windowMs = options.deezerWindowMs ?? DEEZER_QUOTA_WINDOW_MS;
  const lastAt = new Map();
  const tails = new Map();
  const deezerRecent = [];

  return function paceHost(host) {
    const previous = tails.get(host) ?? Promise.resolve();
    const run = previous.then(async () => {
      const gap = spacing[host] ?? fallback;
      const due = (lastAt.get(host) ?? 0) + gap;
      let at = clock();
      if (due > at) {
        await wait(due - at);
        at = clock();
      }
      if (host === 'api.deezer.com') {
        while (deezerRecent.length > 0 && deezerRecent[0] <= at - windowMs) {
          deezerRecent.shift();
        }
        if (deezerRecent.length >= limit) {
          const hold = deezerRecent[0] + windowMs - at + 1;
          if (hold > 0) {
            await wait(hold);
            at = clock();
          }
          while (deezerRecent.length > 0 && deezerRecent[0] <= at - windowMs) {
            deezerRecent.shift();
          }
        }
        deezerRecent.push(at);
      }
      lastAt.set(host, at);
    });
    tails.set(
      host,
      run.then(
        () => undefined,
        () => undefined
      )
    );
    return run;
  };
}

export const paceHost = createHostPacer();
export const paceCorpusHost = createHostPacer({ fallbackSpacing: 500 });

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
  const deezer = deezerRefusals(recordings);
  if (deezer.length > 0) {
    issues.push(
      `recordings contain ${deezer.length} Deezer 403 or quota responses; re-record before scoring (${deezer.slice(0, 3).join(', ')})`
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
  const deezer = deezerRefusals(recorded);
  if (deezer.length > 0) {
    return `refusing to record ${deezer.length} Deezer 403 or quota responses: ${deezer.slice(0, 8).join(', ')}`;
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
  const deezer = deezerRefusals(body.responses);
  if (refused.length || incomplete.length || deezer.length) {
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
    if (deezer.length) {
      console.error(
        `Deezer 403 or quota responses recorded (${deezer.length}):`
      );
      console.error(deezer.join('\n'));
    }
    process.exit(1);
  }
  console.log('MusicBrainz 503s in recordings: 0');
  console.log('Incomplete artist-alias recordings: 0');
  console.log('Deezer 403 or quota responses in recordings: 0');
}

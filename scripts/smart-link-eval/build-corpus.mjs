#!/usr/bin/env node
/**
 * Rebuilds the smart link eval corpus from live provider data (JOV-16519).
 *
 *   node scripts/smart-link-eval/build-corpus.mjs            # dry run, prints the plan
 *   node scripts/smart-link-eval/build-corpus.mjs --write    # rewrites fixtures/tracks.json
 *
 * The first corpus was written on a network that blocked every provider, so 84
 * of its 95 positive cases carry placeholder ids (zzEval…, 999…, ZZEVL26…).
 * Scoring the engine against them measures it against answers we wrote
 * ourselves. This script replaces each placeholder with a real catalog record:
 *
 * - Identity: a Deezer search for the recalled artist and title, kept only when
 *   Deezer's own artist and title match the recall. Its ISRC, artist and title
 *   become the expectation. A MusicBrainz ISRC lookup that credits the same
 *   artist is recorded as a second source (`confirmedBy`).
 * - Input: a real link for the case's bucket. Deezer and ISRC inputs come from
 *   the Deezer record. Spotify, YouTube and Tidal inputs come from the
 *   MusicBrainz recording's url-rels, or a recalled link that MusicBrainz's URL
 *   lookup ties to the same recording. Apple inputs come from an iTunes search
 *   whose artist and title match.
 * - Providers: Deezer from its record; YouTube and Tidal from MusicBrainz
 *   url-rels, else `unverified` (unscored), never guessed.
 *
 * A positive case with no real identity or input moves to `excluded` with the
 * reason, so the score only counts real cases. Negatives are kept as written.
 * Free endpoints only, at each provider's published rate, cached under .cache/.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatBiomeJson } from '../lib/format-biome-json.mjs';
import {
  deezerRefusalDetail,
  HOST_SPACING_MS,
  isDeezerQuota,
  isProviderRefusal,
  isRefusalError,
  MAX_REFUSAL_ATTEMPTS,
  paceCorpusHost,
  retryDelayMs,
} from './provider-retry.mjs';
import { sameArtist, sameTitle } from './score.mjs';
import {
  classifyUrl,
  withYoutubeAlternates,
  youtubeRelationUrls,
} from './url-rels.mjs';

export {
  classifyUrl,
  HOST_SPACING_MS,
  isRefusalError,
  retryDelayMs,
  withYoutubeAlternates,
  youtubeRelationUrls,
};

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const TRACKS = path.join(HERE, 'fixtures/tracks.json');
const CACHE = path.join(ROOT, '.cache/smart-link-eval/corpus');
const USER_AGENT = 'Jovie/1.0.0 (https://jov.ie)';

const PLACEHOLDER = /zzEval|ZZEVL26|\/999\d{6}|[?&]i=999\d{6}/;

export function isPlaceholder(value) {
  return PLACEHOLDER.test(String(value ?? ''));
}

export function needsRebuild(testCase) {
  if (testCase.negative) return false;
  const identity = testCase.expected?.identity ?? {};
  return (
    isPlaceholder(testCase.input) ||
    isPlaceholder(identity.isrc) ||
    !/^live:/.test(identity.source ?? '')
  );
}

/** Picks the first row whose own artist and title match the recall. */
export function pickMatch(identity, rows, read) {
  return (
    rows.find(row => {
      const { artist, title } = read(row);
      return sameArtist(identity, artist) && sameTitle(identity.title, title);
    }) ?? null
  );
}

export function creditName(recording) {
  return (recording?.['artist-credit'] ?? [])
    .map(credit => `${credit?.name ?? ''}${credit?.joinphrase ?? ''}`)
    .join('')
    .trim();
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function getJson(rawUrl) {
  const key = createHash('sha256').update(rawUrl).digest('hex');
  const file = path.join(CACHE, `${key}.json`);
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  const host = new URL(rawUrl).hostname;
  for (let attempt = 1; attempt <= MAX_REFUSAL_ATTEMPTS; attempt += 1) {
    await paceCorpusHost(host);
    let response;
    try {
      response = await fetch(rawUrl, {
        headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      if (attempt === MAX_REFUSAL_ATTEMPTS) throw error;
      await sleep(retryDelayMs(attempt, null));
      continue;
    }
    const text = await response.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    // A 403 is an edge block. Code 4 is the quota, and it arrives as HTTP 200.
    // Neither is a catalog answer, and neither is cached.
    if (
      host === 'api.deezer.com' &&
      (response.status === 403 || isDeezerQuota(body))
    ) {
      console.error(
        deezerRefusalDetail(rawUrl, response.status, response.headers, text)
      );
      if (attempt === MAX_REFUSAL_ATTEMPTS) break;
      await sleep(retryDelayMs(attempt, response.headers.get('retry-after')));
      continue;
    }
    if (isProviderRefusal(response.status)) {
      // A 503/429 is a throttle, never an answer and never a cache hit.
      // Hosted runners share egress IPs, so MusicBrainz often refuses for
      // someone else's traffic: wait as told, then back off further.
      if (attempt === MAX_REFUSAL_ATTEMPTS) break;
      await sleep(retryDelayMs(attempt, response.headers.get('retry-after')));
      continue;
    }
    if (response.status !== 404 && body === null) {
      throw new Error(
        `${rawUrl}: provider returned non-JSON (${response.status})`
      );
    }
    const stored = response.status === 404 ? { notFound: true } : body;
    fs.mkdirSync(CACHE, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(stored));
    return stored;
  }
  throw new Error(`${rawUrl}: provider kept refusing (429/503)`);
}

async function deezerRecord(identity) {
  const q = `artist:"${identity.artist}" track:"${identity.title}"`;
  const search = await getJson(
    `https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=10`
  );
  let rows = Array.isArray(search?.data) ? search.data : [];
  const read = row => ({ artist: row?.artist?.name, title: row?.title });
  let hit = pickMatch(identity, rows, read);
  if (!hit) {
    // Strict field search misses some non-Latin and featured titles.
    const loose = await getJson(
      `https://api.deezer.com/search?q=${encodeURIComponent(`${identity.artist} ${identity.title}`)}&limit=10`
    );
    rows = Array.isArray(loose?.data) ? loose.data : [];
    hit = pickMatch(identity, rows, read);
  }
  if (!hit) return null;
  const track = await getJson(`https://api.deezer.com/track/${hit.id}`);
  if (!track?.isrc) return null;
  return {
    id: String(track.id),
    isrc: String(track.isrc).toUpperCase(),
    artist: track.artist?.name ?? hit.artist?.name,
    title: track.title ?? hit.title,
    readable: track.readable !== false,
    url: `https://www.deezer.com/track/${track.id}`,
  };
}

/**
 * Deezer's own track for an ISRC. The same recording often sits on several
 * releases (single and album), and the engine looks it up this way.
 */
async function deezerByIsrc(isrc) {
  const track = await getJson(`https://api.deezer.com/track/isrc:${isrc}`);
  if (!track?.id || track?.error) return null;
  return {
    isrc: String(track.isrc ?? '').toUpperCase(),
    readable: track.readable !== false,
    url: `https://www.deezer.com/track/${track.id}`,
  };
}

/** Other Deezer links that carry the same ISRC and play here. */
export function sameRecordingAlternates(primaryUrl, isrc, rows) {
  const urls = rows
    .filter(row => row && row.isrc === isrc && row.readable && row.url)
    .map(row => row.url)
    .filter(url => url !== primaryUrl);
  return [...new Set(urls)];
}

/** Lucene phrase for a MusicBrainz search field; quotes and backslashes escaped. */
function phrase(value) {
  return `"${String(value ?? '').replace(/["\\]/g, ' ')}"`;
}

/**
 * Identity from a MusicBrainz recording search, for tracks Deezer search
 * misses (often non-Latin titles or artists Deezer does not carry). Deezer
 * presence is then checked by ISRC.
 */
async function musicBrainzIdentity(identity) {
  const query = `artist:${phrase(identity.artist)} AND recording:${phrase(identity.title)}`;
  const search = await getJson(
    `https://musicbrainz.org/ws/2/recording?query=${encodeURIComponent(query)}&limit=10&fmt=json`
  );
  const rows = (search?.recordings ?? []).filter(row => row?.isrcs?.length);
  const hit = pickMatch(identity, rows, row => ({
    artist: creditName(row),
    title: row?.title,
  }));
  if (!hit) return null;
  const isrc = String(hit.isrcs[0]).toUpperCase();
  const onDeezer = await getJson(`https://api.deezer.com/track/isrc:${isrc}`);
  const found = onDeezer?.id && !onDeezer?.error;
  return {
    id: found ? String(onDeezer.id) : null,
    isrc,
    artist: creditName(hit),
    title: hit.title,
    readable: found ? onDeezer.readable !== false : false,
    url: found ? `https://www.deezer.com/track/${onDeezer.id}` : null,
    source: 'musicbrainz search + deezer isrc',
  };
}

async function musicBrainzRecording(identity, isrc) {
  const lookup = await getJson(
    `https://musicbrainz.org/ws/2/isrc/${isrc}?inc=artist-credits&fmt=json`
  );
  const recording = (lookup?.recordings ?? []).find(item =>
    sameArtist(identity, creditName(item))
  );
  if (!recording) return null;
  const full = await getJson(
    `https://musicbrainz.org/ws/2/recording/${recording.id}?inc=url-rels&fmt=json`
  );
  const links = {};
  const youtubeUrls = youtubeRelationUrls(full?.relations);
  for (const relation of full?.relations ?? []) {
    const resource = relation?.url?.resource;
    const kind = classifyUrl(resource);
    if (kind && !relation.ended && !links[kind]) links[kind] = resource;
  }
  return { id: recording.id, links, youtubeUrls };
}

/** True when MusicBrainz ties a link to the given recording. */
async function linkIsRecording(resource, recordingId) {
  if (!resource || !recordingId) return false;
  const body = await getJson(
    `https://musicbrainz.org/ws/2/url?resource=${encodeURIComponent(resource)}&inc=recording-rels&fmt=json`
  );
  return (body?.relations ?? []).some(
    relation => relation?.recording?.id === recordingId
  );
}

async function appleLink(identity) {
  const term = `${identity.artist} ${identity.title}`;
  const body = await getJson(
    `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&country=US&limit=10`
  );
  const rows = Array.isArray(body?.results) ? body.results : [];
  const hit = pickMatch(identity, rows, row => ({
    artist: row?.artistName,
    title: row?.trackName,
  }));
  if (!hit?.trackId || !hit?.collectionId) return null;
  return `https://music.apple.com/us/album/${hit.collectionId}?i=${hit.trackId}`;
}

/**
 * The recalled name stays an alias when the live record spells the artist
 * another way (Kino on Apple, Кино on Deezer): both name the same act.
 */
export function mergeAliases(recalled, liveArtist) {
  const live = String(liveArtist ?? '')
    .trim()
    .toLowerCase();
  const seen = new Set();
  return [...(recalled.artistAliases ?? []), recalled.artist]
    .map(name => String(name ?? '').trim())
    .filter(name => {
      const key = name.toLowerCase();
      if (!name || key === live || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

const SOURCE = date => `live: deezer search + track (${date})`;

function present(url, source) {
  return { status: 'present', url, source };
}

function unverified(source) {
  return { status: 'unverified', url: null, source };
}

function withAlternates(expectation, alternates, date) {
  if (!alternates.length) return expectation;
  return {
    ...expectation,
    alternates,
    alternatesSource: `live: deezer track/isrc, same ISRC on another release (${date})`,
  };
}

/** Rebuilds one positive case; returns { case } or { excluded: reason }. */
export async function rebuildCase(testCase, date, fetchers) {
  const recalled = testCase.expected.identity;
  const deezer =
    (await fetchers.deezer(recalled)) ??
    (await fetchers.musicBrainzIdentity?.(recalled)) ??
    null;
  if (!deezer) {
    return {
      excluded:
        'no Deezer or MusicBrainz record matches the recalled artist and title',
    };
  }
  const identitySource = deezer.source
    ? `live: ${deezer.source} (${date})`
    : SOURCE(date);
  const artistAliases = mergeAliases(recalled, deezer.artist);
  /** @type {{ isrc: string, artist: string, artistAliases?: string[], title: string, source: string, confirmedBy?: string }} */
  const identity = {
    isrc: deezer.isrc,
    artist: deezer.artist,
    ...(artistAliases.length ? { artistAliases } : {}),
    title: deezer.title,
    source: identitySource,
  };
  // A MusicBrainz outage loses only the links it would add, not the case.
  const mb = await fetchers.musicBrainz(recalled, deezer.isrc).catch(error => {
    if (isRefusalError(error)) throw error;
    return null;
  });
  if (mb) identity.confirmedBy = `musicbrainz recording ${mb.id}`;
  const links = mb?.links ?? {};

  const isIsrcInput = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/i.test(testCase.input);
  let input = null;
  let inputSource = null;
  if (isIsrcInput) {
    input = deezer.isrc;
    inputSource = identitySource;
  } else if (testCase.bucket === 'deezer') {
    input = deezer.url;
    inputSource = identitySource;
  } else if (testCase.bucket === 'apple_music') {
    input = await fetchers.apple(recalled);
    inputSource = `live: itunes search, artist and title match (${date})`;
  } else {
    const kind = testCase.bucket;
    if (links[kind]) {
      input = links[kind];
      inputSource = `live: musicbrainz url-rel (${date})`;
    } else if (
      !isPlaceholder(testCase.input) &&
      (await fetchers.linkIsRecording(testCase.input, mb?.id))
    ) {
      input = testCase.input;
      inputSource = `live: musicbrainz url lookup confirms recall (${date})`;
    }
  }
  if (!input) {
    return { excluded: `no real ${testCase.bucket} link for this recording` };
  }

  const providers = {
    spotify: links.spotify
      ? present(links.spotify, `live: musicbrainz url-rel (${date})`)
      : testCase.bucket === 'spotify' && !isIsrcInput
        ? present(input, inputSource)
        : unverified(
            'no live source; Spotify is unscored without Web API credentials'
          ),
    apple_music: unverified(
      'skipped: Apple Music catalog verification needs a developer token'
    ),
    youtube: links.youtube
      ? withYoutubeAlternates(
          present(links.youtube, `live: musicbrainz url-rel (${date})`),
          mb?.youtubeUrls,
          date
        )
      : testCase.bucket === 'youtube' && !isIsrcInput
        ? present(input, inputSource)
        : unverified('no MusicBrainz url-rel'),
    tidal: links.tidal
      ? present(links.tidal, `live: musicbrainz url-rel (${date})`)
      : testCase.bucket === 'tidal' && !isIsrcInput
        ? present(input, inputSource)
        : unverified('no MusicBrainz url-rel'),
    deezer: !deezer.url
      ? unverified('no Deezer track for this ISRC; another version may exist')
      : deezer.readable
        ? withAlternates(
            present(deezer.url, identitySource),
            sameRecordingAlternates(deezer.url, deezer.isrc, [
              await fetchers.deezerByIsrc?.(deezer.isrc).catch(() => null),
            ]),
            date
          )
        : {
            status: 'absent',
            url: null,
            source: `live: Deezer reports readable: false in this region (${date})`,
          },
  };
  return {
    case: {
      ...testCase,
      input,
      inputSource,
      expected: { ...testCase.expected, identity, providers },
    },
  };
}

export async function main(argv = process.argv.slice(2)) {
  const write = argv.includes('--write');
  const date = new Date().toISOString().slice(0, 10);
  const corpus = JSON.parse(fs.readFileSync(TRACKS, 'utf8'));
  const fetchers = {
    deezer: deezerRecord,
    musicBrainz: musicBrainzRecording,
    musicBrainzIdentity,
    deezerByIsrc,
    apple: appleLink,
    linkIsRecording,
  };
  const cases = [];
  const excluded = [...(corpus.excluded ?? [])];
  for (const testCase of corpus.cases) {
    if (!needsRebuild(testCase)) {
      cases.push(testCase);
      continue;
    }
    let result;
    try {
      result = await rebuildCase(testCase, date, fetchers);
    } catch (error) {
      // A throttle that survived every retry is not a missing catalog row.
      // Fail the rebuild so a 503 is never written as the answer.
      if (isRefusalError(error)) throw error;
      result = {
        excluded: `provider error: ${String(error?.message ?? error).slice(0, 120)}`,
      };
    }
    if (result.case) {
      cases.push(result.case);
      console.log(`ok       ${testCase.id}  ${result.case.input}`);
    } else {
      excluded.push({
        id: testCase.id,
        bucket: testCase.bucket,
        reason: result.excluded,
        recalled: testCase.expected.identity,
      });
      console.log(`excluded ${testCase.id}  ${result.excluded}`);
    }
  }
  const positives = cases.filter(item => !item.negative).length;
  console.log(
    `\n${positives} real positive cases, ${excluded.length} excluded`
  );
  if (write) {
    const next = {
      ...corpus,
      note: `Positive cases are real catalog records from free provider APIs (build-corpus.mjs, ${date}); each expectation names its source. Cases no provider could confirm are listed under excluded and are not scored. Negatives are synthetic by design.`,
      cases,
      excluded,
    };
    fs.writeFileSync(TRACKS, formatBiomeJson(next));
  }
  return { cases, excluded };
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
) {
  main().catch(error => {
    console.error(error);
    process.exit(1);
  });
}

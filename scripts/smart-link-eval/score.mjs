/**
 * Scoring and the baseline gate for the smart link eval (JOV-16519).
 * Pure functions: run.mjs feeds them the corpus and the harness observations.
 */
import { idFromUrl } from './contract.mjs';

/** Providers with scored precision and recall. */
export const SCORED_PROVIDERS = Object.freeze(['youtube', 'tidal', 'deezer']);

/** Expectations kept in tracks.json but not scored, and why. */
export const SKIPPED_PROVIDERS = Object.freeze({
  spotify:
    'no Web API credentials in the eval (Spotify is used only through its Web API, never scraped); its client reports unavailable, as in a Spotify outage',
  apple_music:
    'Apple Music catalog verification needs a developer token; expectations are unverified',
});

/**
 * DSP URL families the create path rejects on purpose. YouTube and Tidal
 * track URLs have an indexed-recording verifier, so they are identity cases:
 * a rejection is a miss, not a pass. Drop a family from this list when it
 * gains a verifier, which is the marker that the eval scores it again.
 */
export const UNSUPPORTED_INPUT_BUCKETS = Object.freeze([]);

const FAMILY = {
  spotify: 'spotify',
  apple_music: 'apple_music',
  itunes: 'apple_music',
  youtube: 'youtube',
  youtube_music: 'youtube',
  tidal: 'tidal',
  deezer: 'deezer',
};

export function providerFamily(key) {
  return FAMILY[key] ?? key;
}

export function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/** Drops featured-artist credits only; remix, edit and remaster labels stay. */
function stripFeatured(value) {
  return String(value ?? '')
    .replace(/[([](?:feat\.?|ft\.?|featuring|with)\s[^)\]]*[)\]]/giu, ' ')
    .replace(/\s(?:feat\.?|ft\.?|featuring)\s.*$/iu, ' ');
}

export function sameTitle(expected, found) {
  const a = normalizeText(stripFeatured(expected));
  const b = normalizeText(stripFeatured(found));
  return a !== '' && a === b;
}

export function sameArtist(identity, found) {
  const target = normalizeText(stripFeatured(found));
  if (!target) return false;
  const names = [identity.artist, ...(identity.artistAliases ?? [])].map(name =>
    normalizeText(stripFeatured(name))
  );
  return names.some(name => {
    if (!name) return false;
    if (name === target) return true;
    // "Mark Ronson and Bruno Mars" still credits Mark Ronson first.
    return target.startsWith(`${name} `);
  });
}

function percentile(values, fraction) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil(fraction * sorted.length) - 1)
  );
  return sorted[index];
}

function ratio(numerator, denominator) {
  return denominator === 0
    ? null
    : Math.round((numerator / denominator) * 10_000) / 10_000;
}

const YOUTUBE_VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

function isYoutubeWatchHost(hostname) {
  return (
    hostname === 'youtube.com' ||
    hostname === 'www.youtube.com' ||
    hostname === 'm.youtube.com' ||
    hostname === 'music.youtube.com'
  );
}

/**
 * The public catalog projection, applied before scoring so a watch link that
 * lost its video id cannot pass. Must stay aligned with preservedQuery in
 * apps/web/lib/music-resolver/public-projection.ts.
 */
export function projectScoredUrl(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) {
    return null;
  }
  url.hash = '';
  if (url.hostname === 'youtu.be') {
    const videoId = url.pathname.split('/').filter(Boolean)[0] ?? '';
    if (!YOUTUBE_VIDEO_ID.test(videoId)) return null;
    url.pathname = `/${videoId}`;
    url.search = '';
    return url.href;
  }
  if (isYoutubeWatchHost(url.hostname) && /^\/watch\/?$/.test(url.pathname)) {
    const ids = url.searchParams.getAll('v');
    const videoId = ids[0];
    if (ids.length !== 1 || !videoId || !YOUTUBE_VIDEO_ID.test(videoId)) {
      return null;
    }
    url.pathname = '/watch';
    url.search = '';
    url.searchParams.set('v', videoId);
    return url.href;
  }
  const appleTrack =
    url.hostname === 'music.apple.com' ||
    url.hostname === 'geo.music.apple.com' ||
    url.hostname === 'itunes.apple.com' ||
    url.hostname === 'apple.co'
      ? url.searchParams.get('i')
      : null;
  url.search = '';
  if (appleTrack && /^\d+$/.test(appleTrack))
    url.searchParams.set('i', appleTrack);
  return url.href;
}

function scoredId(provider, rawUrl) {
  const projected = projectScoredUrl(rawUrl);
  return projected ? idFromUrl(provider, projected) : null;
}

function expectedIds(expectation, provider) {
  if (expectation?.status !== 'present') return [];
  return [expectation.url, ...(expectation.alternates ?? [])]
    .map(url => scoredId(provider, url))
    .filter(Boolean);
}

function returnedIds(observation, provider) {
  return (observation?.providers ?? [])
    .filter(link => providerFamily(link.key) === provider)
    .map(link => scoredId(provider, link.url))
    .filter(Boolean);
}

function hasLink(observation) {
  return (
    observation?.status === 'resolved' &&
    (observation.providers?.length ?? 0) > 0
  );
}

/**
 * The verdict for one positive case in one scenario. A DSP family the create
 * path cannot verify is correctly handled by rejecting the input, so its
 * identities are not scored and an accepted input is the failure.
 */
export function judgeCase(testCase, observation, expectsRejection = false) {
  const failures = [];
  const identity = testCase.expected.identity;
  if (expectsRejection) {
    return observation?.parsed?.kind === 'invalid' &&
      observation.parsed.code === 'UNSUPPORTED_INPUT'
      ? { recognized: true, identity: false, failures }
      : {
          recognized: false,
          identity: false,
          failures: ['unsupported_family_accepted'],
        };
  }
  if (observation?.parsed?.kind !== 'track') {
    return { recognized: false, identity: false, failures: ['not_recognized'] };
  }
  if (observation.status !== 'resolved') {
    failures.push(`not_resolved:${observation.status}`);
    return { recognized: true, identity: false, failures };
  }
  const isrcOk =
    !identity.isrc ||
    String(observation.isrc ?? '').toUpperCase() === identity.isrc;
  const artistOk = sameArtist(identity, observation.artist);
  const titleOk = sameTitle(identity.title, observation.title);
  if (!isrcOk) failures.push('wrong_or_missing_isrc');
  if (!artistOk) {
    failures.push(observation.artist ? 'wrong_artist' : 'missing_artist');
  }
  if (!titleOk) failures.push('wrong_title');
  for (const provider of SCORED_PROVIDERS) {
    const expectation = testCase.expected.providers[provider];
    if (!expectation || expectation.status === 'unverified') continue;
    const wanted = expectedIds(expectation, provider);
    const got = returnedIds(observation, provider);
    if (expectation.status === 'absent' && got.length > 0) {
      failures.push(`${provider}:unexpected_link`);
    }
    if (expectation.status === 'present') {
      if (!got.some(id => wanted.includes(id))) {
        failures.push(`${provider}:missing`);
      }
      if (got.some(id => !wanted.includes(id))) {
        failures.push(`${provider}:wrong_link`);
      }
    }
  }
  return {
    recognized: true,
    identity: isrcOk && artistOk && titleOk,
    wrongArtist: Boolean(observation.artist) && !artistOk,
    failures,
  };
}

/** A result with at least one correct link from a provider other than `down`. */
function coveredDespite(testCase, observation, down) {
  if (!hasLink(observation)) return false;
  return SCORED_PROVIDERS.filter(provider => provider !== down).some(
    provider => {
      const wanted = expectedIds(
        testCase.expected.providers[provider],
        provider
      );
      return returnedIds(observation, provider).some(id => wanted.includes(id));
    }
  );
}

export function scoreRun(cases, observations, scenarios) {
  const index = new Map(
    observations.map(item => [`${item.scenario}:${item.caseId}`, item])
  );
  const base = id => index.get(`base:${id}`);
  const positives = cases.filter(testCase => !testCase.negative);
  const expectsRejection = testCase =>
    UNSUPPORTED_INPUT_BUCKETS.includes(testCase.bucket) &&
    /^https?:\/\//i.test(testCase.input);
  const expectedRejections = positives.filter(expectsRejection);
  const negatives = cases.filter(testCase => testCase.negative);
  const failed = [];
  let recognized = 0;
  let identityOk = 0;
  let wrongArtist = 0;
  const counts = Object.fromEntries(
    SCORED_PROVIDERS.map(provider => [provider, { tp: 0, fp: 0, fn: 0 }])
  );
  const byBucket = {};
  for (const testCase of positives) {
    const observation = base(testCase.id);
    const verdict = judgeCase(
      testCase,
      observation,
      expectsRejection(testCase)
    );
    const bucket = (byBucket[testCase.bucket] ??= { cases: 0, identity: 0 });
    bucket.cases += 1;
    if (verdict.identity) bucket.identity += 1;
    if (verdict.recognized) recognized += 1;
    if (verdict.identity) identityOk += 1;
    if (verdict.wrongArtist) wrongArtist += 1;
    for (const provider of SCORED_PROVIDERS) {
      const expectation = testCase.expected.providers[provider];
      if (!expectation || expectation.status === 'unverified') continue;
      const wanted = expectedIds(expectation, provider);
      const got =
        observation?.status === 'resolved'
          ? returnedIds(observation, provider)
          : [];
      const hit = got.some(id => wanted.includes(id));
      counts[provider].tp += hit ? 1 : 0;
      counts[provider].fn += expectation.status === 'present' && !hit ? 1 : 0;
      counts[provider].fp += got.filter(id => !wanted.includes(id)).length;
    }
    if (verdict.failures.length > 0) {
      failed.push({ testCase, observation, failures: verdict.failures });
    }
  }
  let unsupportedRejected = 0;
  for (const testCase of expectedRejections) {
    if (judgeCase(testCase, base(testCase.id), true).recognized) {
      unsupportedRejected += 1;
    }
  }
  let negativesRejected = 0;
  for (const testCase of negatives) {
    const observation = base(testCase.id);
    if (!hasLink(observation)) {
      negativesRejected += 1;
      continue;
    }
    for (const link of observation.providers) {
      const provider = providerFamily(link.key);
      if (counts[provider]) counts[provider].fp += 1;
    }
    failed.push({
      testCase,
      observation,
      failures: ['negative_produced_link'],
    });
  }
  const providers = Object.fromEntries(
    SCORED_PROVIDERS.map(provider => {
      const { tp, fp, fn } = counts[provider];
      return [
        provider,
        {
          precision: ratio(tp, tp + fp),
          recall: ratio(tp, tp + fn),
          tp,
          fp,
          fn,
        },
      ];
    })
  );
  const outage = {};
  for (const scenario of scenarios.filter(item => item !== 'base')) {
    const eligible = positives.filter(testCase =>
      coveredDespite(testCase, base(testCase.id), scenario)
    );
    const kept = eligible.filter(testCase =>
      coveredDespite(
        testCase,
        index.get(`${scenario}:${testCase.id}`),
        scenario
      )
    );
    outage[scenario] = {
      eligible: eligible.length,
      kept: kept.length,
      keptIds: kept.map(testCase => testCase.id),
      rate: ratio(kept.length, eligible.length),
      lost: eligible
        .filter(testCase => !kept.includes(testCase))
        .map(testCase => testCase.id),
    };
  }
  const latencies = positives
    .concat(negatives)
    .map(testCase => base(testCase.id)?.ms)
    .filter(value => typeof value === 'number');
  return {
    metrics: {
      cases: cases.length,
      inputRecognized: ratio(recognized, positives.length),
      identityAccuracy: ratio(identityOk, positives.length),
      negativesRejected: ratio(negativesRejected, negatives.length),
      unsupportedRejected: ratio(
        unsupportedRejected,
        expectedRejections.length
      ),
      wrongArtist,
      providers,
      outage: Object.fromEntries(
        Object.entries(outage).map(([key, value]) => [key, value.rate])
      ),
      latencyMs: {
        p50: percentile(latencies, 0.5),
        p95: percentile(latencies, 0.95),
      },
    },
    identityByBucket: byBucket,
    outage,
    failed,
  };
}

/**
 * Every quality score must stay at or above the committed baseline;
 * wrongArtist must not rise. Latency is reported, not gated: replayed
 * timings measure this machine, not the providers.
 *
 * Outage ratios stay in metrics.outage and the scorecard. They are not a
 * failing floor: a new case that resolves normally and fails in an outage
 * lowers the ratio and is still an improvement. The failing outage check
 * is outageKeptRegressions.
 */
export function compareToBaseline(metrics, baseline) {
  const regressions = [];
  const atLeast = (label, value, floor) => {
    if (floor === null || floor === undefined) return;
    if (value === null || value === undefined || value + 1e-9 < floor) {
      regressions.push(`${label}: ${value} < baseline ${floor}`);
    }
  };
  atLeast('inputRecognized', metrics.inputRecognized, baseline.inputRecognized);
  atLeast(
    'identityAccuracy',
    metrics.identityAccuracy,
    baseline.identityAccuracy
  );
  atLeast(
    'negativesRejected',
    metrics.negativesRejected,
    baseline.negativesRejected
  );
  atLeast(
    'unsupportedRejected',
    metrics.unsupportedRejected,
    baseline.unsupportedRejected
  );
  if (metrics.wrongArtist > (baseline.wrongArtist ?? 0)) {
    regressions.push(
      `wrongArtist: ${metrics.wrongArtist} > baseline ${baseline.wrongArtist ?? 0}`
    );
  }
  for (const [provider, floors] of Object.entries(baseline.providers ?? {})) {
    const current = metrics.providers?.[provider] ?? {};
    atLeast(`${provider}.precision`, current.precision, floors.precision);
    atLeast(`${provider}.recall`, current.recall, floors.recall);
  }
  return regressions;
}

/**
 * Every case that resolved under a provider outage on the committed
 * recording must still resolve. A missing survivor list fails closed.
 * The ratio can hide one lost survivor behind new coverage; this cannot.
 */
export function outageKeptRegressions(outage, floor) {
  const regressions = [];
  const required = floor?.outageKept;
  const providers = [
    ...new Set([
      ...Object.keys(floor?.metrics?.outage ?? {}),
      ...Object.keys(outage ?? {}),
    ]),
  ].sort();
  for (const provider of providers) {
    const ids = required?.[provider];
    if (!Array.isArray(ids)) {
      regressions.push(`outage.${provider}: missing committed survivor list`);
      continue;
    }
    const kept = new Set(outage?.[provider]?.keptIds ?? []);
    const lost = ids.filter(id => !kept.has(id));
    if (lost.length > 0) {
      regressions.push(
        `outage.${provider}: lost previously surviving ${lost.join(', ')}`
      );
    }
  }
  return regressions;
}

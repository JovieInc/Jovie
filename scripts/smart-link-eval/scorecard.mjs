import { DEEZER_FEED } from '../../apps/web/lib/music-resolver/parity/permissions.ts';
/**
 * Provider scorecard for the smart link eval (JOV-17367).
 *
 * Pure: corpus cases, harness observations, and the published vendor lists
 * already committed in the resolver parity catalog. No network. A vendor
 * per-song result is never estimated.
 */
import { idFromUrl } from './contract.mjs';
import { OUTAGE_PROVIDERS } from './replay.mjs';
import {
  judgeCase,
  providerFamily,
  SKIPPED_PROVIDERS,
  scoreRun,
  UNSUPPORTED_INPUT_BUCKETS,
} from './score.mjs';
import { selectSplit } from './split.mjs';

/** Target services the corpus names. Order is the table order. */
export const SERVICES = Object.freeze([
  'spotify',
  'apple_music',
  'youtube',
  'tidal',
  'deezer',
]);

const SPLITS = Object.freeze(['all', 'dev', 'holdout']);

const LABEL = {
  spotify: 'Spotify',
  apple_music: 'Apple Music',
  youtube: 'YouTube',
  tidal: 'Tidal',
  deezer: 'Deezer',
  musicbrainz: 'MusicBrainz',
};

/**
 * Published Musicfetch slugs this resolver can judge, plan, or cannot measure.
 * Any slug absent here is not possible: no free verifier, and the vendor API
 * is not a permitted benchmark.
 */
const MUSICFETCH_COVERAGE = {
  deezer: {
    mark: 'rights-blocked',
    reason: `Paid use not permitted without written agreement. [Developer terms](${DEEZER_FEED.termsUrl}), ${DEEZER_FEED.termsDate}. Frozen answers are not permission.`,
  },
  youtube: {
    mark: 'supported',
    reason:
      'Scored when a MusicBrainz url-rel verifies the recording. A YouTube URL input is an identity case. A miss stays a miss.',
  },
  tidal: {
    mark: 'supported',
    reason:
      'Scored when a MusicBrainz url-rel verifies the recording. A Tidal URL input is an identity case. A miss stays a miss.',
  },
  'youtube-music': {
    mark: 'supported',
    reason:
      'Same family as youtube. The engine maps youtube_music to youtube, and this eval scores music.youtube.com links as youtube.',
  },
  'apple-music': {
    mark: 'planned',
    reason:
      'The iTunes lookup exists, but the recorded row carries no ISRC, so an Apple URL does not fan out. Not scored. The repair is separate from this measurement.',
  },
  spotify: {
    mark: 'not possible',
    reason:
      'Spotify is used only through its Web API. This eval has no credentials and does not scrape, so a present expectation stays unscored.',
  },
};

const UNMEASURED_VENDOR = {
  mark: 'not possible',
  reason:
    'No free verifier in this resolver. Musicfetch terms forbid using their API as a substitutable link-matching benchmark, and the subscription is inactive. Per-song results are unknown.',
};

export function expectsRejection(testCase) {
  return (
    !testCase.negative &&
    UNSUPPORTED_INPUT_BUCKETS.includes(testCase.bucket) &&
    /^https?:\/\//i.test(testCase.input)
  );
}

function expectedIds(expectation, provider) {
  if (expectation?.status !== 'present') return [];
  return [expectation.url, ...(expectation.alternates ?? [])]
    .map(url => idFromUrl(provider, url))
    .filter(Boolean);
}

function returnedIds(observation, provider) {
  return (observation?.providers ?? [])
    .filter(link => providerFamily(link.key) === provider)
    .map(link => idFromUrl(provider, link.url) ?? link.url);
}

function baseIndex(observations) {
  return new Map(
    observations
      .filter(item => item.scenario === 'base')
      .map(item => [item.caseId, item])
  );
}

/**
 * Target-service outcome for one identity-scored case.
 * An expected rejection or a negative is not a target outcome.
 * Unsupported is neither a match nor a miss.
 */
export function serviceVerdict(testCase, observation, provider) {
  if (testCase.negative || expectsRejection(testCase)) return null;
  const expectation = testCase.expected?.providers?.[provider];
  if (
    SKIPPED_PROVIDERS[provider] ||
    !expectation ||
    expectation.status === 'unverified'
  ) {
    return 'unsupported';
  }
  const wanted = expectedIds(expectation, provider);
  const got =
    observation?.status === 'resolved'
      ? returnedIds(observation, provider)
      : [];
  if (got.some(id => !wanted.includes(id))) return 'wrong';
  if (expectation.status === 'absent') return 'correct';
  if (got.some(id => wanted.includes(id))) return 'correct';
  return 'abstained';
}

export function tally(cases, observations, provider) {
  const index = baseIndex(observations);
  const counts = {
    correct: 0,
    wrong: 0,
    abstained: 0,
    unsupported: 0,
    n: 0,
  };
  for (const testCase of cases) {
    const verdict = serviceVerdict(testCase, index.get(testCase.id), provider);
    if (!verdict) continue;
    counts[verdict] += 1;
    counts.n += 1;
  }
  return counts;
}

function eligible(counts) {
  return counts.correct + counts.wrong + counts.abstained;
}

function label(key) {
  return LABEL[key] ?? key;
}

function cell(counts) {
  return `${counts.n} | ${counts.correct} | ${counts.wrong} | ${counts.abstained} | ${counts.unsupported}`;
}

function identityCount(cases, observations) {
  const index = baseIndex(observations);
  let ok = 0;
  for (const testCase of cases) {
    if (
      judgeCase(testCase, index.get(testCase.id), expectsRejection(testCase))
        .identity
    ) {
      ok += 1;
    }
  }
  return { ok, n: cases.length };
}

function rejectionCount(cases, observations) {
  const index = baseIndex(observations);
  const expected = cases.filter(expectsRejection);
  let rejected = 0;
  for (const testCase of expected) {
    if (judgeCase(testCase, index.get(testCase.id), true).recognized) {
      rejected += 1;
    }
  }
  return { rejected, n: expected.length };
}

export function parseMusicfetchServices(source) {
  const match = source.match(
    /export const MUSICFETCH_DOCUMENTED_SERVICES = \[([\s\S]*?)\] as const;/
  );
  if (!match) {
    throw new Error(
      'MUSICFETCH_DOCUMENTED_SERVICES is missing from the parity catalog'
    );
  }
  const services = [...match[1].matchAll(/'([^']+)'/g)].map(item => item[1]);
  if (services.length === 0) {
    throw new Error('MUSICFETCH_DOCUMENTED_SERVICES parsed empty');
  }
  return services;
}

export function parseReviewedOn(source) {
  const match = source.match(
    /MUSICFETCH_TERMS_REVIEWED_ON = '(\d{4}-\d{2}-\d{2})'/
  );
  if (!match) throw new Error('MUSICFETCH_TERMS_REVIEWED_ON is missing');
  return match[1];
}

export function parseChartmetricDocsUrl(source) {
  const match = source.match(/CHARTMETRIC_DOCS_URL = '([^']+)'/);
  if (!match) throw new Error('CHARTMETRIC_DOCS_URL is missing');
  return match[1];
}

export function parseChartmetricReference(source) {
  const count = source.match(
    /export const CHARTMETRIC_ENDPOINT_COUNT = (\d+);/
  );
  const version = source.match(/version: '([^']+)'/);
  const retrievedOn = source.match(/retrievedOn: '(\d{4}-\d{2}-\d{2})'/);
  if (!count || !version || !retrievedOn) {
    throw new Error('Chartmetric published reference is missing');
  }
  return {
    count: Number(count[1]),
    version: version[1],
    retrievedOn: retrievedOn[1],
  };
}

export function musicfetchCoverage(slug) {
  return MUSICFETCH_COVERAGE[slug] ?? UNMEASURED_VENDOR;
}

/**
 * Public docs cannot carry a competitor brand the scrubber blocks. The
 * classification still happens; only the rendered name is withheld.
 */
export function publicServiceLabel(slug) {
  return /\baudiomack\b/i.test(slug) ? 'redacted-slug' : slug;
}

function rankGaps(cases, observations) {
  return SERVICES.map(service => ({
    service,
    ...tally(cases, observations, service),
  }))
    .filter(row => eligible(row) > 0)
    .sort((left, right) => {
      const leftElig = eligible(left);
      const rightElig = eligible(right);
      const byGap = right.abstained * leftElig - left.abstained * rightElig;
      if (byGap !== 0) return byGap;
      return left.service < right.service ? -1 : 1;
    });
}

/**
 * Markdown scorecard. Deterministic: no clock, no latency, no vendor guesses.
 */
export function renderScorecard({
  cases,
  observations,
  territory = 'US',
  musicfetchServices,
  musicfetchReviewedOn,
  chartmetric,
}) {
  const lines = [
    '# Smart link resolver scorecard',
    '',
    'Generated by `node scripts/smart-link-eval/run.mjs --scorecard` from the committed corpus and recordings. Replay only. No live provider calls. A vendor per-song result is unknown, never estimated.',
    '',
    `Territory: ${territory}. Object type: track. Release, edition and artist resolution are unmeasured, not zero. Listener-demand weight is unknown: this artifact has no first-party aggregate, and raw customer records are not read. An unsupported or unmeasured service is not low demand and is not a match.`,
    '',
    '## Identity',
    '',
    '| Split | n | Correct identity | Wrong artist |',
    '|---|---|---|---|',
  ];
  for (const split of SPLITS) {
    const splitCases = selectSplit(cases, split);
    const scored = scoreRun(splitCases, observations, OUTAGE_PROVIDERS);
    const positives = splitCases.filter(testCase => !testCase.negative);
    lines.push(
      `| ${split} | ${positives.length} | ${scored.metrics.identityAccuracy ?? 'n/a'} | ${scored.metrics.wrongArtist} |`
    );
  }
  lines.push(
    '',
    'Correct identity by input, all cases. A scored URL and another input in the same bucket are counted apart. A YouTube or Tidal URL that does not resolve is an identity miss, not a pass.',
    ''
  );
  const buckets = [...new Set(cases.map(testCase => testCase.bucket))];
  for (const bucket of buckets) {
    const positives = cases.filter(
      testCase => testCase.bucket === bucket && !testCase.negative
    );
    const urls = positives.filter(testCase =>
      /^https?:\/\//i.test(testCase.input)
    );
    const scoredUrls = urls.filter(testCase => !expectsRejection(testCase));
    const rejectedUrls = urls.filter(expectsRejection);
    const other = positives.filter(
      testCase => !/^https?:\/\//i.test(testCase.input)
    );
    const urlIdentity = identityCount(scoredUrls, observations);
    const rejected = rejectionCount(rejectedUrls, observations);
    const otherIdentity = identityCount(other, observations);
    lines.push(
      `- ${label(bucket)}: scored URL ${urlIdentity.ok}/${urlIdentity.n}, rejected URL ${rejected.rejected}/${rejected.n}, other input ${otherIdentity.ok}/${otherIdentity.n}`
    );
  }
  lines.push(
    '',
    '## Target service',
    '',
    'Each identity-scored case is one of correct, wrong, abstained or unsupported. n is that count. A negative is not a target outcome, so it is not in n. Unsupported is not a miss and not a match. Abstained is a present expectation with no emitted link. Wrong is an emitted id the catalog does not want.',
    '',
    '| Service | Split | n | correct | wrong | abstained | unsupported |',
    '|---|---|---|---|---|---|---|'
  );
  for (const service of SERVICES) {
    for (const split of SPLITS) {
      const counts = tally(selectSplit(cases, split), observations, service);
      lines.push(`| ${label(service)} | ${split} | ${cell(counts)} |`);
    }
  }
  lines.push(
    '',
    'Unweighted abstention among judgeable cases (abstained / correct + wrong + abstained), all cases. Demand weight is unknown, so this is not a listener ranking. A service with no judgeable expectation is omitted, not ranked as zero.',
    '',
    '| Service | Eligible | Abstained | Unweighted gap |',
    '|---|---|---|---|'
  );
  for (const row of rankGaps(cases, observations)) {
    const judgeable = eligible(row);
    lines.push(
      `| ${label(row.service)} | ${judgeable} | ${row.abstained} | ${row.abstained}/${judgeable} |`
    );
  }
  lines.push(
    '',
    '## Input by target',
    '',
    'US tracks, all cases. A YouTube or Tidal URL that does not resolve stays an identity miss, counted above.',
    '',
    '| Input | Target | n | correct | wrong | abstained | unsupported |',
    '|---|---|---|---|---|---|---|'
  );
  for (const bucket of buckets) {
    const inputCases = cases.filter(testCase => testCase.bucket === bucket);
    for (const service of SERVICES) {
      const counts = tally(inputCases, observations, service);
      lines.push(`| ${label(bucket)} | ${label(service)} | ${cell(counts)} |`);
    }
  }
  lines.push(
    '',
    '## Unsupported inputs',
    '',
    'No input family is an expected rejection. A YouTube or Tidal URL that does not resolve is an identity miss, counted above. This table is empty until a new unsupported family exists.',
    '',
    '| Split | n | Rejected |',
    '|---|---|---|'
  );
  for (const split of SPLITS) {
    const row = rejectionCount(selectSplit(cases, split), observations);
    lines.push(`| ${split} | ${row.n} | ${row.rejected} |`);
  }
  lines.push(
    '',
    '## Known gaps',
    '',
    'These positives stay misses. Do not change identityAccuracy so a rejection counts as a pass, and do not drop these rows when the scorecard is regenerated.',
    '',
    '- am-10, am-14: iTunes resolves the title and artist. MusicBrainz has no url-rel, and no ISRC comes back.',
    '- yt-01: the music.youtube.com URL names one recording with several ISRCs. The YouTube path abstains. That one-ISRC adoption stays Spotify-only.',
    '- yt-15: MusicBrainz credits 米津玄師 and Deezer confirms Kenshi Yonezu for the same ISRC. The name check abstains.',
    '- yt-20: the artist and ISRC JPU902403204 match, but the title is the Dome Tour recording, not 白日.',
    '',
    'A Spotify URL with several ISRCs adopts one only when Deezer confirms that same artist, title and duration. Zero matches, several matches, a missing duration, or a Deezer outage abstain, and the ISRC stays off the catalog row. sp-15 still abstains: two ISRCs confirm the same artist, title and duration.',
    '',
    '## Outage',
    '',
    'A case another provider already covers, that still resolves when this provider is down. Rate is kept / eligible. The rate is reported, not a failing floor. The failing check is the committed survivor list: a case that resolved under this outage on the committed recording must still resolve.',
    '',
    '| Provider | All | Dev | Holdout |',
    '|---|---|---|---|'
  );
  for (const provider of OUTAGE_PROVIDERS) {
    const cells = SPLITS.map(split => {
      const scored = scoreRun(
        selectSplit(cases, split),
        observations,
        OUTAGE_PROVIDERS
      );
      const row = scored.outage[provider];
      return row ? `${row.kept}/${row.eligible}` : 'n/a';
    });
    lines.push(`| ${label(provider)} | ${cells.join(' | ')} |`);
  }
  lines.push(
    '',
    'Latency is not frozen here. Replay timing is wall clock, not a catalog fact. The eval run reports it and does not gate on it.',
    '',
    '## Vendor published lists',
    '',
    `Musicfetch documented services, terms reviewed ${musicfetchReviewedOn}. Per-song Musicfetch results are unknown.`,
    '',
    '| Service | Coverage | Reason |',
    '|---|---|---|'
  );
  for (const slug of musicfetchServices) {
    const row = musicfetchCoverage(slug);
    lines.push(`| ${publicServiceLabel(slug)} | ${row.mark} | ${row.reason} |`);
  }
  lines.push(
    '',
    'One published service name is withheld in this public doc. The generator still classifies that slug as not possible, for the same reason as the other unmeasured services.',
    '',
    `The parity catalog's second published API: ${chartmetric.count} endpoints, OpenAPI ${chartmetric.version}, retrieved ${chartmetric.retrievedOn}. The docs URL is withheld here for the same reason.`,
    '',
    'Coverage: not possible. Public documentation grants no data-use rights, and no written terms permit retaining a competitive per-song benchmark. Measured outcome parity is unknown. Per-song results are unknown.',
    '',
    'MusicBrainz relationship types were not re-crawled for this scorecard. A host listed there is not support, and is not a measured gap.'
  );
  return `${lines.join('\n')}\n`;
}

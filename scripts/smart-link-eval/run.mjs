#!/usr/bin/env node
/**
 * Smart link resolution eval (JOV-16519).
 *
 *   node scripts/smart-link-eval/run.mjs --offline   # CI: replay, no network
 *   node scripts/smart-link-eval/run.mjs --live      # free provider APIs, cached
 *   node scripts/smart-link-eval/run.mjs --live --record   # also refresh fixtures/recordings.json
 *   node scripts/smart-link-eval/run.mjs --offline --update-baseline
 *   node scripts/smart-link-eval/run.mjs --scorecard
 *
 * Runs the engine's input parsing and resolution over fixtures/tracks.json, scores it,
 * replays each provider outage, writes failed cases to the engine's regression
 * fixture, and exits non-zero when a score falls below fixtures/score-floor.json
 * or a previously surviving outage case is lost. Outage ratios are reported,
 * not a failing floor.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatBiomeJson } from '../lib/format-biome-json.mjs';
import { buildContractResponses } from './contract.mjs';
import {
  incompleteAliasRecordings,
  musicBrainzRefusals,
  omittedAliasLookups,
  withoutMusicBrainzRefusals,
} from './provider-retry.mjs';
import { OUTAGE_PROVIDERS } from './replay.mjs';
import {
  compareToBaseline,
  outageKeptRegressions,
  SCORED_PROVIDERS,
  SKIPPED_PROVIDERS,
  scoreRun,
} from './score.mjs';
import {
  parseChartmetricReference,
  parseMusicfetchServices,
  parseReviewedOn,
  renderScorecard,
} from './scorecard.mjs';
import { selectSplit } from './split.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');

/**
 * Engine entry points the harness drives. Named as repo paths so CI's
 * dependency selection reruns this eval when any of them changes.
 */
export const ENGINE_SOURCES = Object.freeze([
  'apps/web/lib/smart-link-mvp/parse-input.ts',
  'apps/web/lib/smart-link-mvp/create-link.ts',
  'apps/web/lib/smart-link-mvp/match.ts',
  'apps/web/lib/music-resolver/smart-link.ts',
  'apps/web/lib/music-resolver/in-house.ts',
  'apps/web/lib/music-resolver/in-house-sources.ts',
  'apps/web/lib/music-resolver/verified-catalog.ts',
  'apps/web/lib/music-resolver/catalog-names.ts',
  'apps/web/lib/music-resolver/catalog-url-isrc.ts',
  'apps/web/lib/discography/provider-links.ts',
  'apps/web/lib/dsp-enrichment/providers/musicbrainz.ts',
  'apps/web/lib/dsp-enrichment/providers/musicbrainz-recording-url.ts',
  'apps/web/lib/agent-acquisition/release-resolution.ts',
]);

export const PATHS = Object.freeze({
  tracks: path.join(HERE, 'fixtures/tracks.json'),
  recordings: path.join(HERE, 'fixtures/recordings.json'),
  baseline: path.join(HERE, 'fixtures/score-floor.json'),
  // './'-prefixed so CI's dependency selection follows these TS files too.
  config: path.join(HERE, './vitest.config.mts'),
  harness: path.join(HERE, './harness.eval.ts'),
  fixture: path.join(HERE, 'fixtures/regressions.json'),
  scorecard: path.join(ROOT, 'docs/evals/smart-links/scorecard.md'),
  musicfetchPermissions: path.join(
    ROOT,
    'apps/web/lib/music-resolver/parity/permissions.ts'
  ),
  chartmetricEndpoints: path.join(
    ROOT,
    'apps/web/lib/music-resolver/parity/chartmetric-endpoints.ts'
  ),
  cache: path.join(ROOT, '.cache/smart-link-eval/http'),
});

function parseArgs(argv) {
  const flags = new Set(argv.filter(arg => arg.startsWith('--')));
  const scenarioArg = argv.find(arg => arg.startsWith('--scenarios='));
  const caseArg = argv.find(arg => arg.startsWith('--cases='));
  const splitArg = argv.find(arg => arg.startsWith('--split='));
  return {
    only: caseArg ? new Set(caseArg.slice(8).split(',').filter(Boolean)) : null,
    // dev: the cases the improvement loop tunes on; holdout: the hidden fifth.
    split: splitArg ? splitArg.slice(8) : 'all',
    mode: flags.has('--live') ? 'live' : 'offline',
    record: flags.has('--record'),
    updateBaseline: flags.has('--update-baseline'),
    // --check (CI): write nothing, and fail when the committed fixture is stale.
    check: flags.has('--check'),
    scorecard: flags.has('--scorecard'),
    writeFixture: !flags.has('--no-fixture') && !flags.has('--check'),
    json: flags.has('--json'),
    scenarios: scenarioArg
      ? ['base', ...scenarioArg.slice(12).split(',').filter(Boolean)]
      : ['base', ...OUTAGE_PROVIDERS],
  };
}

/** Offline gate: a committed MusicBrainz 503 is a throttle, not an answer. */
function aliasRequests(results) {
  return (results ?? [])
    .filter(row => !row.scenario || row.scenario === 'base')
    .flatMap(row => row.requests ?? []);
}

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

function readJson(file, fallback) {
  return fs.existsSync(file)
    ? JSON.parse(fs.readFileSync(file, 'utf8'))
    : fallback;
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, formatBiomeJson(value));
}

function vitestEntry() {
  const require = createRequire(path.join(ROOT, 'apps/web/package.json'));
  return path.join(
    path.dirname(require.resolve('vitest/package.json')),
    'vitest.mjs'
  );
}

/** Runs the harness in apps/web's module graph and returns its observations. */
export function runHarness({ mode, scenarios, cases, recordedResponses }) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'smart-link-eval-'));
  const casesFile = path.join(work, 'cases.json');
  const replayFile = path.join(work, 'replay.json');
  const outFile = path.join(work, 'observations.json');
  const recordFile = path.join(work, 'recorded.json');
  writeJson(casesFile, { cases });
  writeJson(replayFile, { responses: recordedResponses });
  const child = spawnSync(
    process.execPath,
    [vitestEntry(), 'run', '--config', PATHS.config, '--reporter=dot'],
    {
      cwd: ROOT,
      encoding: 'utf8',
      env: {
        ...process.env,
        SMART_LINK_EVAL_MODE: mode,
        SMART_LINK_EVAL_CASES: casesFile,
        SMART_LINK_EVAL_RECORDINGS: replayFile,
        SMART_LINK_EVAL_OUT: outFile,
        SMART_LINK_EVAL_SCENARIOS: scenarios.join(','),
        SMART_LINK_EVAL_CACHE: PATHS.cache,
        SMART_LINK_EVAL_RECORD_OUT: mode === 'live' ? recordFile : '',
      },
      maxBuffer: 64 * 1024 * 1024,
    }
  );
  if (child.status !== 0 || !fs.existsSync(outFile)) {
    const tail = `${child.stdout ?? ''}${child.stderr ?? ''}`
      .split('\n')
      .slice(-40)
      .join('\n');
    throw new Error(`Eval harness failed (exit ${child.status}):\n${tail}`);
  }
  const observations = readJson(outFile, null);
  const recorded = readJson(recordFile, { responses: {} }).responses;
  fs.rmSync(work, { recursive: true, force: true });
  return { ...observations, recorded };
}

function pct(value) {
  return value === null || value === undefined
    ? 'n/a'
    : `${(value * 100).toFixed(1)}%`;
}

function report(metrics, outage, failed, misses, mode) {
  const lines = [
    `Smart link eval (${mode}): ${metrics.cases} cases`,
    `  input recognized   ${pct(metrics.inputRecognized)}`,
    `  correct identity   ${pct(metrics.identityAccuracy)}`,
    `  negatives rejected ${pct(metrics.negativesRejected)}`,
    `  unsupported rejected ${pct(metrics.unsupportedRejected)}`,
    `  wrong artist       ${metrics.wrongArtist} (target 0)`,
    `  latency p50/p95    ${metrics.latencyMs.p50} ms / ${metrics.latencyMs.p95} ms`,
    '  provider      precision  recall   (tp/fp/fn)',
  ];
  for (const provider of SCORED_PROVIDERS) {
    const row = metrics.providers[provider];
    lines.push(
      `  ${provider.padEnd(13)} ${pct(row.precision).padEnd(10)} ${pct(row.recall).padEnd(8)} (${row.tp}/${row.fp}/${row.fn})`
    );
  }
  for (const [provider, reason] of Object.entries(SKIPPED_PROVIDERS)) {
    lines.push(`  ${provider.padEnd(13)} skipped: ${reason}`);
  }
  lines.push('  outage (cases another provider covers that still resolve)');
  for (const [provider, row] of Object.entries(outage)) {
    lines.push(
      `  ${provider.padEnd(13)} ${pct(row.rate).padEnd(10)} ${row.kept}/${row.eligible}${row.lost.length ? ` lost: ${row.lost.join(', ')}` : ''}`
    );
  }
  lines.push(`  failed cases: ${failed.length}`);
  if (misses.length > 0) {
    lines.push(`  replay misses (answered 404): ${misses.length}`);
  }
  return lines.join('\n');
}

function scoredExpectations(testCase) {
  if (!testCase.expected.identity) return { identity: null };
  return {
    identity: testCase.expected.identity,
    providers: Object.fromEntries(
      SCORED_PROVIDERS.flatMap(provider => {
        const expectation = testCase.expected.providers[provider];
        return expectation && expectation.status !== 'unverified'
          ? [
              [
                provider,
                {
                  status: expectation.status,
                  url: expectation.url,
                  ...(expectation.alternates
                    ? { alternates: expectation.alternates }
                    : {}),
                },
              ],
            ]
          : [];
      })
    ),
  };
}

/** The closed loop: every failed case, with the responses that replay it. */
export function regressionFixture(failed, outage, responses, mode) {
  return {
    $schema: 'jovie.smart-link-eval.regressions/v1',
    generatedBy: 'scripts/smart-link-eval/run.mjs',
    issue: 'JOV-16519',
    mode,
    note: 'Regenerated by every eval run. Each case carries the provider responses (IDs, URLs and identity fields only) that reproduce it with a stubbed fetch.',
    cases: failed.map(({ testCase, observation, failures }) => ({
      id: testCase.id,
      category: testCase.category,
      negative: testCase.negative,
      input: testCase.input,
      failures,
      expected: scoredExpectations(testCase),
      observed: {
        parsed: observation?.parsed ?? null,
        status: observation?.status ?? null,
        title: observation?.title ?? null,
        artist: observation?.artist ?? null,
        isrc: observation?.isrc ?? null,
        providers: observation?.providers ?? [],
        ...(observation?.error ? { error: observation.error } : {}),
      },
      responses: Object.fromEntries(
        (observation?.requests ?? []).flatMap(key =>
          responses[key]
            ? [
                [
                  key,
                  { status: responses[key].status, body: responses[key].body },
                ],
              ]
            : []
        )
      ),
    })),
    outageLosses: Object.entries(outage).flatMap(([provider, row]) =>
      row.lost.map(caseId => ({ caseId, provider }))
    ),
  };
}

export function main(argv = process.argv.slice(2)) {
  const options = parseArgs(argv);
  const started = Date.now();
  const corpus = readJson(PATHS.tracks, null);
  if (options.only) {
    // A partial run is for debugging: it neither gates nor rewrites outputs.
    corpus.cases = corpus.cases.filter(item => options.only.has(item.id));
    options.updateBaseline = false;
    options.writeFixture = false;
    options.check = false;
  }
  if (options.split !== 'all') {
    // A split run scores one side only: it neither gates nor rewrites outputs.
    corpus.cases = selectSplit(corpus.cases, options.split);
    options.only ??= new Set(corpus.cases.map(item => item.id));
    options.updateBaseline = false;
    options.writeFixture = false;
    options.check = false;
  }
  const recordings = readJson(PATHS.recordings, { responses: {} }).responses;
  // Live recordings win over contract answers for the same request.
  const responses = {
    ...buildContractResponses(corpus.cases, corpus.territory),
    ...recordings,
  };
  const run = runHarness({
    mode: options.mode,
    scenarios: options.scenarios,
    cases: corpus.cases,
    recordedResponses: options.mode === 'offline' ? responses : {},
  });
  const { metrics, outage, failed, identityByBucket } = scoreRun(
    corpus.cases,
    run.results,
    options.scenarios
  );
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  if (options.record && options.mode === 'live') {
    const freshRefusals = musicBrainzRefusals(run.recorded);
    const stripped = incompleteAliasRecordings(run.recorded);
    if (freshRefusals.length > 0) {
      throw new Error(
        `refusing to record ${freshRefusals.length} MusicBrainz 503/429 responses: ${freshRefusals.slice(0, 8).join(', ')}`
      );
    }
    if (stripped.length > 0) {
      throw new Error(
        `refusing to record ${stripped.length} artist-alias responses without alias name and type: ${stripped.slice(0, 8).join(', ')}`
      );
    }
    const merged = withoutMusicBrainzRefusals({
      ...recordings,
      ...run.recorded,
    });
    const replay = runHarness({
      mode: 'offline',
      scenarios: ['base'],
      cases: corpus.cases,
      recordedResponses: {
        ...buildContractResponses(corpus.cases, corpus.territory),
        ...merged,
      },
    });
    const omitted = omittedAliasLookups(aliasRequests(replay.results), merged);
    if (omitted.length > 0) {
      throw new Error(
        `refusing to record: the engine requests an artist-alias URL the recording omits: ${omitted.slice(0, 8).join(', ')}`
      );
    }
    writeJson(PATHS.recordings, {
      $schema: 'jovie.smart-link-eval.recordings/v1',
      note: 'Minimized live provider responses (IDs, URLs, identity fields). Never full payloads. A MusicBrainz 503 is a throttle, not an answer, and is never stored.',
      responses: Object.fromEntries(
        Object.entries(merged).sort(([a], [b]) => (a < b ? -1 : 1))
      ),
    });
  }
  const fixture = formatBiomeJson(
    regressionFixture(failed, outage, responses, options.mode)
  );
  const staleFixture =
    options.check &&
    (!fs.existsSync(PATHS.fixture) ||
      fs.readFileSync(PATHS.fixture, 'utf8') !== fixture);
  if (options.writeFixture) {
    fs.mkdirSync(path.dirname(PATHS.fixture), { recursive: true });
    fs.writeFileSync(PATHS.fixture, fixture);
  }
  if (options.updateBaseline) {
    const previous = readJson(PATHS.baseline, null) ?? {};
    const previousKept = previous.outageKept ?? {};
    const outageKept = {};
    for (const provider of new Set([
      ...Object.keys(previousKept),
      ...Object.keys(outage),
    ])) {
      const prior = Array.isArray(previousKept[provider])
        ? previousKept[provider]
        : [];
      const current = outage[provider]?.keptIds ?? [];
      // Union only. Deleting a survivor id is a manual floor edit, never a refresh.
      outageKept[provider] = [...new Set([...prior, ...current])].sort();
    }
    const { latencyMs: _latency, cases: _cases, ...gated } = metrics;
    writeJson(PATHS.baseline, {
      $schema: 'jovie.smart-link-eval.floor/v1',
      mode: options.mode,
      note:
        previous.note ??
        'Committed floor for run.mjs --offline. Raise it when the engine improves; never lower it to land a change.',
      outageKept,
      metrics: {
        ...gated,
        providers: Object.fromEntries(
          Object.entries(gated.providers).map(([provider, row]) => [
            provider,
            { precision: row.precision, recall: row.recall },
          ])
        ),
      },
    });
  }
  const baseline = readJson(PATHS.baseline, null);
  const recordingIssues =
    options.mode === 'offline' && !options.only
      ? recordingRegressions(recordings)
      : [];
  const regressions = options.only
    ? []
    : [
        ...(baseline
          ? [
              ...compareToBaseline(metrics, baseline.metrics),
              ...outageKeptRegressions(outage, baseline),
            ]
          : ['score-floor.json missing']),
        ...recordingIssues,
      ];
  if (staleFixture) {
    regressions.push(
      'regression fixture is stale: run `node scripts/smart-link-eval/run.mjs --offline` and commit scripts/smart-link-eval/fixtures/regressions.json'
    );
  }
  const fullRun = !options.only;
  const permissions = fullRun
    ? fs.readFileSync(PATHS.musicfetchPermissions, 'utf8')
    : '';
  const scorecard = fullRun
    ? renderScorecard({
        cases: corpus.cases,
        observations: run.results,
        territory: corpus.territory ?? 'US',
        musicfetchServices: parseMusicfetchServices(permissions),
        musicfetchReviewedOn: parseReviewedOn(permissions),
        chartmetric: parseChartmetricReference(
          fs.readFileSync(PATHS.chartmetricEndpoints, 'utf8')
        ),
      })
    : null;
  const committedScorecard =
    scorecard && fs.existsSync(PATHS.scorecard)
      ? fs.readFileSync(PATHS.scorecard, 'utf8')
      : '';
  if (scorecard && options.check && committedScorecard !== scorecard) {
    regressions.push(
      'scorecard is stale: run `node scripts/smart-link-eval/run.mjs --scorecard` and commit docs/evals/smart-links/scorecard.md'
    );
  }
  if (
    scorecard &&
    !options.check &&
    (options.scorecard || options.writeFixture)
  ) {
    fs.mkdirSync(path.dirname(PATHS.scorecard), { recursive: true });
    fs.writeFileSync(PATHS.scorecard, scorecard);
  }
  if (options.json) {
    console.log(
      JSON.stringify({
        metrics,
        identityByBucket,
        outage,
        regressions,
        seconds,
      })
    );
  } else {
    console.log(
      report(metrics, outage, failed, run.misses ?? [], options.mode)
    );
    console.log(
      `  identity by input: ${Object.entries(identityByBucket)
        .map(([bucket, row]) => `${bucket} ${row.identity}/${row.cases}`)
        .join(', ')}`
    );
    console.log(`  finished in ${seconds}s`);
    console.log(
      options.only
        ? '  baseline: not checked (partial run)'
        : regressions.length === 0
          ? '  baseline: pass'
          : `  baseline: FAIL\n    ${regressions.join('\n    ')}`
    );
  }
  // Live scores depend on today's catalogs; only the replayed run gates.
  return options.mode === 'offline' && regressions.length > 0 ? 1 : 0;
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
) {
  try {
    process.exitCode = main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 2;
  }
}

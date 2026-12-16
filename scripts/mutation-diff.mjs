#!/usr/bin/env node
// @queue-drift-baseline {"baseline":"scripts/mutation-score-baseline.json","semantic":"unreviewed"}
// Diff-scoped mutation testing on changed high-risk apps/web source.
//
//   node scripts/mutation-diff.mjs --base <sha> --head <sha>
//   node scripts/mutation-diff.mjs --files apps/web/lib/cron/auth.ts
//
// Exits non-zero when selection or execution fails (a broken harness must not
// look like a clean run), and when a baselined file scores under its floor.
// Scores below --low are flagged. Files with no committed floor stay advisory.

import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import {
  createTestSelector,
  HIGH_RISK_PREFIXES,
  readExecutedTests,
  readModuleSource,
  readReportMutants,
  readTargetExecution,
  readTestSources,
  renderSummary,
  scoreMutants,
  selectHighRiskSources,
  WEB_ROOT,
} from './lib/mutation-diff.mjs';
import {
  buildWorkflowRunUrl,
  fileMutationFloorIssues,
} from './lib/mutation-floor-intake.mjs';
import {
  mutationInputReceipt,
  mutationInputsUnchanged,
  repositoryReader,
} from './lib/mutation-inputs.mjs';
import {
  evaluateMutationScore,
  loadMutationScoreBaseline,
} from './lib/mutation-score-floor.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const webRoot = join(repoRoot, WEB_ROOT);
const scoreBaseline = loadMutationScoreBaseline(
  join(repoRoot, 'scripts/mutation-score-baseline.json')
);

const { values } = parseArgs({
  options: {
    base: { type: 'string' },
    head: { type: 'string', default: 'HEAD' },
    files: { type: 'string' },
    'max-files': { type: 'string', default: '6' },
    'max-tests': { type: 'string', default: '15' },
    low: { type: 'string', default: '60' },
    summary: { type: 'string' },
    scope: { type: 'string', default: 'high-risk' },
    'list-only': { type: 'boolean', default: false },
  },
});

/** @returns {string[]} */
function changedPaths() {
  if (values.files) return values.files.split(/[\s,]+/u).filter(Boolean);
  if (!values.base) {
    throw new Error('pass --base <sha> (and --head) or --files <paths>');
  }
  const diff = spawnSync(
    'git',
    ['diff', '--name-only', '--diff-filter=AMR', values.base, values.head],
    { maxBuffer: 256 * 1024 * 1024, cwd: repoRoot, encoding: 'utf8' }
  );
  if (diff.status !== 0) throw new Error(`git diff failed: ${diff.stderr}`);
  return diff.stdout.split('\n').filter(Boolean);
}

const maxFiles = Number(values['max-files']);
const maxTests = Number(values['max-tests']);
/** @type {[string, number][]} */
const caps = [
  ['max-files', maxFiles],
  ['max-tests', maxTests],
];
for (const [name, value] of caps) {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`--${name} must be a positive integer`);
  }
}
const readModule = readModuleSource(webRoot);
if (!['high-risk', 'all'].includes(values.scope)) {
  throw new Error('--scope must be high-risk or all');
}
// `all` is the rolling sweep: any apps/web source with a related test.
const sources = selectHighRiskSources(changedPaths(), readModule, {
  prefixes: values.scope === 'all' ? null : HIGH_RISK_PREFIXES,
});
const toRun = sources.slice(0, maxFiles);
const skipped = sources.slice(maxFiles);
const selectTests =
  sources.length > 0
    ? createTestSelector(readTestSources(webRoot), readModule)
    : () => [];

const tracked = spawnSync('git', ['ls-files', '-z'], {
  cwd: repoRoot,
  encoding: 'utf8',
  maxBuffer: 256 * 1024 * 1024,
});
if (tracked.status !== 0)
  throw new Error('Mutation input inventory unavailable');
const inputPaths = tracked.stdout.split('\0').filter(Boolean);
const readInput = repositoryReader(repoRoot);
if (!values['list-only']) {
  const head = spawnSync('git', ['rev-parse', values.head], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
  const actual = spawnSync('git', ['rev-parse', 'HEAD'], {
    cwd: repoRoot,
    encoding: 'utf8',
  });
  if (head.status !== 0 || actual.status !== 0 || head.stdout !== actual.stdout)
    throw new Error('--head must match the checked-out commit for execution');
}

/** @type {import('./lib/mutation-diff.mjs').FileResult[]} */
const results = [];
/** @type {string[]} */
const untested = [];
/** @type {{ file: string, reason: string }[]} */
const harnessErrors = [];

for (const source of toRun) {
  try {
    const related = selectTests(source);
    if (related.length === 0) {
      untested.push(source);
      continue;
    }
    // Preserve nearest-import ranking when applying the bounded test budget.
    const tests = related.slice(0, maxTests);
    if (values['list-only']) {
      console.log(`${source}\n  ${tests.join('\n  ')}`);
      continue;
    }
    const receipt = mutationInputReceipt({
      root: WEB_ROOT,
      source,
      tests,
      selector: selectTests,
      tracked: inputPaths,
      read: readInput,
    });
    if (receipt.unresolvedInputs.length)
      throw new Error(
        `Unresolved mutation inputs: ${receipt.unresolvedInputs.join(', ')}`
      );
    const originalSource = readModule(source);
    const reportFile = `reports/mutation/diff/${source.replace(/[^\w.-]+/gu, '_')}.json`;
    const reportPath = join(webRoot, reportFile);
    const testReceipt = `${reportPath}.tests.json`;
    const coverageDir = `${reportPath}.coverage`;
    mkdirSync(dirname(reportPath), { recursive: true });
    // Never accept a stale successful report from a previous invocation.
    rmSync(reportPath, { force: true });
    rmSync(testReceipt, { force: true });
    rmSync(`${reportPath}.evidence.json`, { force: true });
    rmSync(coverageDir, { recursive: true, force: true });
    console.log(`\n▶ ${source} (${tests.length} test file(s))`);
    const baseline = spawnSync(
      process.execPath,
      [
        './node_modules/vitest/vitest.mjs',
        'run',
        '--config',
        'vitest.config.mutation.mjs',
        '--bail',
        '1',
        '--passWithNoTests=false',
        '--reporter',
        'json',
        '--outputFile',
        testReceipt,
        ...tests,
      ],
      {
        cwd: webRoot,
        stdio: 'inherit',
        env: {
          ...process.env,
          STRYKER_MUTATION_SOURCE: source,
          STRYKER_COVERAGE_DIR: coverageDir,
        },
      }
    );
    if (baseline.status !== 0)
      throw new Error('Vitest baseline process failed');
    const executedTests = readExecutedTests(testReceipt);
    const targetExecution = readTargetExecution(
      join(coverageDir, 'coverage-final.json'),
      join(webRoot, source)
    );
    const run = spawnSync(
      join(webRoot, 'node_modules/.bin/stryker'),
      ['run', 'stryker.diff.config.mjs', '--mutate', source],
      {
        cwd: webRoot,
        stdio: 'inherit',
        env: {
          ...process.env,
          STRYKER_TEST_FILES: tests.join(' '),
          STRYKER_REPORT_FILE: reportFile,
        },
      }
    );
    if (run.status !== 0) throw new Error('Stryker process failed');
    const mutants = readReportMutants(reportPath, source, originalSource);
    if (
      !mutationInputsUnchanged(receipt, {
        root: WEB_ROOT,
        rootDir: webRoot,
        selector: selectTests,
        read: readInput,
      })
    )
      throw new Error('Mutation inputs changed during baseline or scoring');
    if (!mutants) throw new Error('Stryker did not report the selected source');
    if (mutants.length === 0) throw new Error('Stryker generated zero mutants');
    const scored = scoreMutants(mutants);
    if (scored.valid === 0 || !scored.complete)
      throw new Error(
        'Stryker evidence is unknown: unresolved or zero valid mutants'
      );
    writeFileSync(
      `${reportPath}.evidence.json`,
      `${JSON.stringify({ receipt, executedTests, targetExecution, scored }, null, 1)}\n`
    );
    results.push({
      file: source,
      tests,
      mutants,
      executedTests,
      targetExecution,
    });
  } catch (error) {
    harnessErrors.push({
      file: source,
      reason: error instanceof Error ? error.message : String(error),
    });
  }
}

/** @type {{ file: string, score: number | null, floor: number, valid?: number }[]} */
const floorFailures = [];
if (!values['list-only']) {
  for (const result of results) {
    const scored = scoreMutants(result.mutants);
    const verdict = evaluateMutationScore(
      result.file,
      scored.score,
      scored.valid,
      scoreBaseline
    );
    if (
      verdict.enforced &&
      verdict.ok === false &&
      typeof verdict.floor === 'number'
    ) {
      floorFailures.push({
        file: verdict.file,
        score: verdict.score,
        floor: verdict.floor,
        valid: scored.valid,
      });
    }
  }
  if (floorFailures.length > 0) {
    // JOV-8857: file one deduped Linear issue per breached file. Filing
    // failures (including a missing LINEAR_API_KEY) are logged and never
    // change the exit code, which stays driven by the floor failures.
    const intake = await fileMutationFloorIssues({
      failures: floorFailures,
      runUrl: buildWorkflowRunUrl(process.env),
      artifactName: process.env.GITHUB_RUN_ID
        ? `mutation-diff-${process.env.GITHUB_RUN_ID}`
        : null,
      sourceSha: process.env.GITHUB_SHA ?? null,
    });
    for (const entry of intake.filed) {
      const where = entry.url ?? entry.identifier ?? entry.reason ?? 'unknown';
      console.log(
        `Linear intake (${entry.file}): ${entry.action ?? 'failed'} — ${where}`
      );
    }
    for (const entry of intake.skipped) {
      console.log(`Linear intake skipped (${entry.file}): ${entry.reason}`);
    }
  }
  const summary = renderSummary({
    sources,
    results,
    untested,
    skipped,
    lowScore: Number(values.low),
    errors: harnessErrors,
    floors: scoreBaseline.files,
    floorFailures,
  });
  console.log(`\n${summary}`);
  if (values.summary) appendFileSync(values.summary, summary);
}

if (values['list-only']) {
  if (sources.length === 0)
    console.log('Skipped: no applicable changed high-risk source files.');
  for (const source of untested)
    console.error(`Selection failed: ${source}: no runtime test import path`);
  for (const error of harnessErrors)
    console.error(`${error.file}: ${error.reason}`);
}
process.exitCode =
  harnessErrors.length > 0 || untested.length > 0 || floorFailures.length > 0
    ? 1
    : 0;

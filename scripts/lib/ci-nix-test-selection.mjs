import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { digestAtRef, gitOutput } from './ci-nix-content-address.mjs';
import { classifyProductLanes } from './product-lane-classifier.mjs';
import { compareRatchet, RATCHET_DIRECTIONS } from './ratchet-core.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
export const MANIFEST_PATH = join(__dirname, 'ci-nix-test-jobs.manifest.json');
export const RATCHET_PATH = join(
  __dirname,
  'ci-nix-test-selection.ratchet.json'
);
export const RATCHET_SCHEMA = 'jovie.ci-nix-test-selection-ratchet/v1';
export const PLAN_SCHEMA = 'jovie.ci-nix-test-selection-plan/v1';

/** @returns {import('./ci-nix-test-jobs.manifest.json') & { sharedInputs: string[], jobs: { id: string, kind: string, inputs: string[] }[] }} */
export function loadManifest(path = MANIFEST_PATH) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/** @param {{ sharedInputs: string[], jobs: { inputs: string[] }[] }} manifest */
export function resolveJobGlobs(manifest, job) {
  const shared = new Set(manifest.sharedInputs ?? []);
  /** @type {string[]} */
  const globs = [];
  for (const entry of job.inputs) {
    if (entry === 'sharedInputs') {
      for (const glob of shared) globs.push(glob);
    } else globs.push(entry);
  }
  return globs;
}

/**
 * @param {string} cwd
 * @param {string} base
 * @param {string} [head]
 */
/** @param {string} line */
function isTriviaDiffLine(line) {
  if (!line.startsWith('+') && !line.startsWith('-')) return true;
  if (line.startsWith('+++') || line.startsWith('---')) return true;
  const body = line.slice(1).trim();
  if (body === '') return true;
  if (body.startsWith('//')) return true;
  if (body.startsWith('/*') || body.startsWith('*') || body.endsWith('*/'))
    return true;
  if (body.startsWith('#') && !body.startsWith('#!')) return true;
  return false;
}

export function isCommentOrWhitespaceOnlyDiff(cwd, base, head = 'HEAD') {
  const mergeBase =
    gitOutput(cwd, ['merge-base', base, head], {
      maxBuffer: 8 * 1024 * 1024,
    }) || gitOutput(cwd, ['rev-parse', base], { maxBuffer: 8 * 1024 * 1024 });
  if (!mergeBase) return false;
  const hasDiff =
    spawnSync('git', ['diff', '--quiet', mergeBase, head], { cwd }).status !==
    0;
  if (!hasDiff) return false;
  const onlyWhitespace =
    spawnSync(
      'git',
      ['diff', '--quiet', '-w', '--ignore-blank-lines', mergeBase, head],
      { cwd }
    ).status === 0;
  if (onlyWhitespace) return true;
  const patch = gitOutput(cwd, ['diff', '-U0', mergeBase, head], {
    maxBuffer: 8 * 1024 * 1024,
  });
  const changed = patch
    .split('\n')
    .filter(line => line.startsWith('+') || line.startsWith('-'));
  return changed.length > 0 && changed.every(line => isTriviaDiffLine(line));
}

/** @param {string[]} changedPaths */
export function isDocsOnlyChange(changedPaths) {
  if (changedPaths.length === 0) return false;
  const receipt = classifyProductLanes(changedPaths);
  return receipt.documentationOnly === true;
}

/**
 * @param {object} options
 * @param {string} options.cwd
 * @param {string} options.baseRef
 * @param {string} [options.headRef]
 * @param {string[]} [options.changedPaths]
 * @param {ReturnType<typeof loadManifest>} [options.manifest]
 */
export function planCiNixTestJobs({
  cwd,
  baseRef,
  headRef = 'HEAD',
  changedPaths,
  manifest = loadManifest(),
}) {
  const paths =
    changedPaths ??
    gitOutput(cwd, ['diff', '--name-only', baseRef, headRef])
      .split('\n')
      .filter(Boolean);

  const docsOnly = isDocsOnlyChange(paths);
  const commentOnly =
    !docsOnly &&
    paths.length > 0 &&
    isCommentOrWhitespaceOnlyDiff(cwd, baseRef, headRef);

  const zeroFreshTests = docsOnly || commentOnly || paths.length === 0;

  /** @type {Record<string, { kind: string, digestBase: string, digestHead: string, fresh: boolean, reason: string }>} */
  const jobs = {};
  let freshTestJobs = 0;
  let freshGateJobs = 0;
  let skippedJobs = 0;

  for (const job of manifest.jobs) {
    const globs = resolveJobGlobs(manifest, job);
    const base = digestAtRef(cwd, baseRef, globs);
    const head = digestAtRef(cwd, headRef, globs);
    let fresh = base.digest !== head.digest;
    let reason = fresh ? 'input-digest-changed' : 'content-address-cache-hit';

    if (zeroFreshTests && job.kind === 'test') {
      fresh = false;
      reason = docsOnly
        ? 'docs-only-zero-fresh-tests'
        : commentOnly
          ? 'comment-only-zero-fresh-tests'
          : 'no-diff-zero-fresh-tests';
    }

    if (fresh) {
      if (job.kind === 'test') freshTestJobs += 1;
      else freshGateJobs += 1;
    } else skippedJobs += 1;

    jobs[job.id] = {
      kind: job.kind,
      digestBase: base.digest,
      digestHead: head.digest,
      fresh,
      reason,
    };
  }

  const totalJobs = manifest.jobs.length;
  const skipFraction = totalJobs === 0 ? 1 : skippedJobs / totalJobs;

  return {
    schema: PLAN_SCHEMA,
    issue: 'JOV-18682',
    baseRef,
    headRef,
    changedFileCount: paths.length,
    docsOnly,
    commentOnly,
    freshTestJobs,
    freshGateJobs,
    skippedJobs,
    totalJobs,
    skipFraction,
    jobs,
  };
}

export function loadSelectionRatchet(path = RATCHET_PATH) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/**
 * Shrink-only ratchet on fresh test jobs for named fixture scenarios.
 *
 * @param {string} fixtureId
 * @param {number} measuredFreshTestJobs
 * @param {object} [ratchet]
 */
export function checkFixtureRatchet(fixtureId, measuredFreshTestJobs, ratchet) {
  const lock = ratchet ?? loadSelectionRatchet();
  const fixture = lock.fixtures?.[fixtureId];
  if (!fixture) {
    return {
      ok: false,
      status: 'missing-fixture',
      fixtureId,
      measuredFreshTestJobs,
    };
  }
  if (fixture.maxFreshTestJobs === 0) {
    return {
      ok: measuredFreshTestJobs === 0,
      status: measuredFreshTestJobs === 0 ? 'within' : 'exceeded',
      fixtureId,
      measuredFreshTestJobs,
      ceiling: 0,
      minSkipFraction: fixture.minSkipFraction ?? null,
    };
  }
  const core = {
    schemaVersion: 1,
    dimension: `ci-nix-test-selection/${fixtureId}`,
    direction: RATCHET_DIRECTIONS.LOCK_DOWN,
    baseline: fixture.maxFreshTestJobs,
    sampleSize: 0,
    updatedAt: lock.updatedAt,
    policy: {
      marginFraction: 0,
      improveEpsilon: 0,
      minSampleSize: 0,
      waiver: null,
    },
  };
  const result = compareRatchet(measuredFreshTestJobs, core);
  return {
    ok: result.ok,
    status: result.status,
    fixtureId,
    measuredFreshTestJobs,
    ceiling: fixture.maxFreshTestJobs,
    minSkipFraction: fixture.minSkipFraction ?? null,
  };
}

/** @param {ReturnType<typeof planCiNixTestJobs>} plan @param {object} fixture */
export function checkPlanAgainstFixture(plan, fixture) {
  const ratchetOk =
    plan.freshTestJobs <= fixture.maxFreshTestJobs &&
    (fixture.minSkipFraction == null ||
      plan.skipFraction >= fixture.minSkipFraction);
  return {
    ok: ratchetOk,
    freshTestJobs: plan.freshTestJobs,
    skipFraction: plan.skipFraction,
    maxFreshTestJobs: fixture.maxFreshTestJobs,
    minSkipFraction: fixture.minSkipFraction ?? null,
  };
}

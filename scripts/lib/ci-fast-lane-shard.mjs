import { spawnSync } from 'node:child_process';
import { readCiContext } from './ci-context.mjs';
import {
  parseSourceGuardBase,
  parseSourceGuardShard,
  partitionSourceGuardEntries,
} from './ci-source-guard-shard.mjs';

const REPO_ROOT = process.cwd();
/** @type {string | undefined} CLI-only state, never inherited by nested tests. */
export let immutableLaneBase;

/**
 * Read once at the CLI boundary. Nested contract tests must see the complete
 * default runner rather than inheriting their parent's workload partition.
 * @param {NodeJS.ProcessEnv} [env]
 */
export function consumeCiFastLaneSelection(env = process.env) {
  const shard = env.CI_FAST_LANE_SHARD;
  const base = env.CI_FAST_LANE_BASE;
  delete env.CI_FAST_LANE_SHARD;
  delete env.CI_FAST_LANE_BASE;
  const selection = {
    shard: parseSourceGuardShard(shard),
    base: parseSourceGuardBase(base),
  };
  if (selection.shard && !selection.base) {
    throw new Error(
      'CI_FAST_LANE_SHARD requires an immutable CI_FAST_LANE_BASE'
    );
  }
  return selection;
}

/** Preserve each entire lane, its command, coverage thresholds and ordering.
 * @template T
 * @param {readonly T[]} lanes
 * @param {import('./ci-source-guard-shard.mjs').SourceGuardShard} [shard]
 * @returns {T[]}
 */
export function selectCiFastLaneShard(lanes, shard) {
  return partitionSourceGuardEntries(lanes, shard);
}

/** Validate the shared immutable base before any selected lane can run. */
export function resolveCiFastLaneSelection(cwd = REPO_ROOT) {
  const selection = consumeCiFastLaneSelection();
  immutableLaneBase = selection.base;
  if (
    immutableLaneBase &&
    spawnSync('git', ['cat-file', '-e', `${immutableLaneBase}^{commit}`], {
      cwd,
      encoding: 'utf8',
    }).status !== 0
  ) {
    throw new Error(
      `Immutable CI fast lane base is unavailable: ${immutableLaneBase}`
    );
  }
  return selection;
}

/**
 * Lane selection for a merge group must cover every entry the head contains.
 * merge_group.base_sha is the entry ahead, so HEADGREEN landed a red entry
 * behind a docs-only green head (#23600, 2026-10-29). Prefer the merge base
 * with live origin/main (fetched by the ci-fast job); fall back to the event base.
 * @param {string} cwd @param {string} fallback
 */
export function mergeGroupDiffBase(cwd, fallback) {
  const result = spawnSync('git', ['merge-base', 'HEAD', 'origin/main'], {
    cwd,
    encoding: 'utf8',
  });
  const sha = `${result.stdout ?? ''}${result.stderr ?? ''}`.trim();
  return result.status === 0 && /^[0-9a-f]{40}$/.test(sha) ? sha : fallback;
}

// On a push to main, origin/main is HEAD; diffing against it hides deletions.
export function changedFilesBase(
  cwd = REPO_ROOT,
  context = readCiContext(process.env)
) {
  if (immutableLaneBase) return immutableLaneBase;
  const fallback = context.scmBase || 'HEAD^1';
  if (context.mode === 'merge_group') return mergeGroupDiffBase(cwd, fallback);
  if (context.mode === 'pull_request') {
    const base = `origin/${context.baseRef || 'main'}`;
    const probe = spawnSync('git', ['rev-parse', '--verify', base], { cwd });
    if (probe.status === 0) return base;
  }
  return fallback;
}

/**
 * @param {readonly string[]} [patterns]
 * @param {string} [cwd]
 * @param {string} [immutableBase]
 */
export function changedFiles(
  patterns = [],
  cwd = REPO_ROOT,
  immutableBase,
  context = readCiContext(process.env)
) {
  const diffBase =
    parseSourceGuardBase(immutableBase) ?? changedFilesBase(cwd, context);
  return filesBetween(cwd, diffBase, patterns, context);
}

/**
 * @param {string} cwd @param {string} diffBase @param {readonly string[]} patterns
 * @param {import('./ci-context.mjs').CiContext} context
 */
export function filesBetween(cwd, diffBase, patterns, context) {
  // A PR diff starts at its merge base; main-only changes are not PR changes.
  const range =
    context.mode === 'pull_request'
      ? [`${diffBase}...HEAD`]
      : [diffBase, 'HEAD'];
  const result = spawnSync(
    'git',
    [
      'diff',
      '--diff-filter=ACDMRT',
      '--name-only',
      '-z',
      ...range,
      '--',
      ...patterns,
    ],
    { cwd, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }
  );
  return result.status === 0 ? result.stdout.split('\0').filter(Boolean) : null;
}

/**
 * Keep Turbo's affected graph as wide as merge-group lane selection.
 * @param {string} [cwd]
 * @param {NodeJS.ProcessEnv} [env]
 */
export function typecheckEnvironment(cwd = REPO_ROOT, env = process.env) {
  if (immutableLaneBase) {
    return {
      ...env,
      TURBO_SCM_BASE: immutableLaneBase,
      TURBO_SCM_HEAD: 'HEAD',
    };
  }
  const context = readCiContext(env);
  return context.mode === 'merge_group'
    ? {
        ...env,
        TURBO_SCM_BASE: mergeGroupDiffBase(cwd, context.scmBase || 'HEAD^1'),
        TURBO_SCM_HEAD: 'HEAD',
      }
    : env;
}

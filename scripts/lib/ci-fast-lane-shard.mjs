import { spawnSync } from 'node:child_process';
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

/** Keep Turbo's affected graph as wide as merge-group lane selection. */
export function typecheckEnvironment(cwd = REPO_ROOT) {
  if (immutableLaneBase) {
    return {
      ...process.env,
      TURBO_SCM_BASE: immutableLaneBase,
      TURBO_SCM_HEAD: 'HEAD',
    };
  }
  return process.env.GITHUB_EVENT_NAME === 'merge_group'
    ? {
        ...process.env,
        TURBO_SCM_BASE: mergeGroupDiffBase(
          cwd,
          process.env.TURBO_SCM_BASE || 'HEAD^1'
        ),
        TURBO_SCM_HEAD: 'HEAD',
      }
    : process.env;
}

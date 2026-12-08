/**
 * Affected-path selector for merge-queue parity twins on the source PR.
 *
 * JOV-13071 / release autonomy: close queue-only `gap` exemptions by running
 * the same command on pull_request when the diff touches that lane's inputs.
 * Twins: typecheck (Wave 2) and remaining cheap lanes (Wave 3).
 */
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  affectsJovieTypecheck,
  affectsWebTestTypecheck,
} from '../lib/ci-repo-lanes.mjs';

const MQ_PARITY_TOOLING =
  /^(scripts\/ci-fast-lanes\.mjs|scripts\/ci\/mq-parity-|\.github\/workflows\/(?:ci|source-validation)\.yml$)/;

/**
 * Paths the remaining ci-fast group (biome, guards, design, ios-fast, …) reads.
 *
 * Do not blanket-match `scripts/`. Aff remaining boots three Setup Node /
 * node_modules restore shards; scripts-only remasure #27416 paid ~104s restore
 * on rem3 for a ~6s pen-token lane when the only scripts/ hit was contract
 * tooling. Design/pen/component scripts still select remaining; scripts-typecheck
 * stays on deterministic stories-scripts (and Aff remaining when selected).
 */
const REMAINING_INPUTS =
  /^(?:apps\/|packages\/|\.github\/|pnpm-lock\.yaml$|package\.json$|turbo\.json$|tsconfig|DESIGN\.md$|design\.tokens\.json$|biome\.json|\.nvmrc$|\.npmrc$|scripts\/(?:invariants\/|pen-review\/|design-|component-))/;

/**
 * Paths that select the Storybook Surface Matrix parity twin on the source PR.
 * Aligns with merge_group ci-storybook-surfaces (run_web product lane + packages).
 */
const STORYBOOK_SURFACES_INPUTS =
  /^(?:apps\/web\/|packages\/(?:ui|extension|observability-ingest|canary-otp|mesh-hub)\/|workers\/(?:prod-liveness|cron-hub)\/|pnpm-lock\.yaml$|package\.json$|turbo\.json$|\.nvmrc$|scripts\/ci\/storybook-surface-matrix\.mjs$)/;

/**
 * @param {readonly string[]} files
 * @returns {{ typecheck: boolean, remaining: boolean, storybook_surfaces: boolean }}
 */
export function selectMqParityScope(files) {
  return {
    typecheck: files.some(
      file =>
        affectsJovieTypecheck(file) ||
        affectsWebTestTypecheck(file) ||
        MQ_PARITY_TOOLING.test(file)
    ),
    remaining: files.some(
      file => REMAINING_INPUTS.test(file) || MQ_PARITY_TOOLING.test(file)
    ),
    storybook_surfaces: files.some(
      file =>
        STORYBOOK_SURFACES_INPUTS.test(file) || MQ_PARITY_TOOLING.test(file)
    ),
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  const base = process.argv[2];
  if (!/^[0-9a-f]{40}$/.test(base ?? '')) {
    throw new Error('Exact diff base SHA required');
  }
  // --no-renames: rename-out of a twin graph must still surface the deleted
  // source path (repo convention; see resolve-merge-group-path-diff).
  const files = execFileSync(
    'git',
    ['diff', '--no-renames', '--name-only', '-z', base, 'HEAD'],
    { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }
  )
    .split('\0')
    .filter(Boolean);
  const scope = selectMqParityScope(files);
  for (const [key, value] of Object.entries(scope)) {
    console.log(`${key}=${value}`);
  }
}

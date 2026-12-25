/**
 * Affected-path selector for merge-queue parity twins on the source PR.
 *
 * JOV-13071 / release autonomy: close queue-only `gap` exemptions by running
 * the same command on pull_request when the diff touches that lane's inputs.
 * Twins: typecheck (Wave 2), remaining cheap lanes (Wave 3), and the Ovie
 * typecheck/build and deterministic eval lanes (JOV-17595 slice 1), and the
 * remaining group's structural commands on the merged tree (JOV-17305).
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
 * Ovie's tsconfig maps `@/*` into apps/web and `@jovie/ui` into packages/ui,
 * so a change in either can break `ovie typecheck` / `ovie build`. The queue
 * runs both on every run_web head; the PR twin runs them when the PR touches
 * that graph or the root build inputs. Markdown never enters the program.
 */
const OVIE_INPUTS =
  /^(?:(?:apps\/(?:ovie|web)|packages)\/(?!.*\.mdx?$)|pnpm-lock\.yaml$|pnpm-workspace\.yaml$|package\.json$|turbo\.json$|tsconfig[^/]*\.json$|\.nvmrc$|\.npmrc$)/;

/**
 * Same pattern as PROMPTFOO_EVAL_PATTERN in .github/scripts/detect-ci-path-changes.sh,
 * which selects ci-promptfoo-evals and ci-golden-eval-set on merge_group.
 * mq-parity-scope.test.mjs fails if the two drift apart.
 */
export const EVAL_INPUTS =
  /^(\.github\/(workflows\/ci\.yml|scripts\/(ci\/[^/]+\.sh|detect-ci-path-changes\.sh|select-ci-structural-lane\.sh))|apps\/web\/tests\/eval\/promptfoo\/|apps\/web\/tests\/eval\/golden\/|apps\/web\/vitest\.config\.golden-eval\.mts|apps\/web\/scripts\/run-golden-eval-set-ci\.sh|apps\/web\/lib\/chat\/|apps\/web\/app\/api\/chat\/|apps\/web\/data\/onboarding-script-promotions\/|apps\/web\/package.*\.json|package.*\.json|pnpm-lock\.yaml)/;

/**
 * The queue runs the structural lane on every group that is not documentation
 * only (select-ci-structural-lane.sh), including scripts-only groups whose
 * coverage floors the remaining twin above never reads (#29537 ejected on
 * scripts/lib/linear-sync-on-merge.mjs statement coverage).
 */
const DOCUMENTATION = /\.mdx?$/;

/**
 * @param {readonly string[]} files
 * @returns {{ typecheck: boolean, remaining: boolean, structural: boolean, ovie: boolean, evals: boolean }}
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
    structural: files.some(
      file => !DOCUMENTATION.test(file) || MQ_PARITY_TOOLING.test(file)
    ),
    ovie: files.some(
      file => OVIE_INPUTS.test(file) || MQ_PARITY_TOOLING.test(file)
    ),
    evals: files.some(
      file => EVAL_INPUTS.test(file) || MQ_PARITY_TOOLING.test(file)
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

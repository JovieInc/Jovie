#!/usr/bin/env node
/**
 * Used by the dedicated `ci-fast-typecheck`, `ci-fast-remaining` and
 * `ci-fast-structural-web` jobs in `.github/workflows/ci.yml` (JOV-4477).
 * Each hosted job checks out and installs once, invokes one value from
 * LANE_GROUPS, and publishes an isolated lane artifact; the aggregate
 * `ci-fast` job also requires the dedicated profile browser admission job.
 * Fail-fast: the first failed lane skips the expensive structural lane so
 * biome/typecheck red does not pay for structural Playwright. Cheap lanes
 * always run so one CI cycle reports every cheap failure instead of hiding
 * later lanes behind the first red one. Skipped lanes still emit a receipt.
 * CI_FAST_FAIL_FAST=false retains structural after failures; no selector runs all lanes.
 * Env: GITHUB_EVENT_NAME, GITHUB_BASE_REF, GITHUB_REF, GITHUB_STEP_SUMMARY
 *   CI_FAST_LANE_GROUP — hosted group selector; omitted locally runs all lanes
 *   CI_FAST_LANE_SHARD — "k/n" partitions whole lanes within a required group
 *   CI_FAST_LANE_BASE — immutable commit shared by source parity workers
 *   CI_FAST_LANES_OUT  — optional path for JSON lane results
 *   TURBO_SCM_BASE     — for typecheck --affected
 *   CI_FAST_SKIP_STRUCTURAL — "true" to skip the remaining group's structural lane
 *   CI_FAST_ONLY_STRUCTURAL — "true" to run only the structural lane
 *   CI_FAST_FAIL_FAST — "false" to run every selected lane even after a failure
 *   CI_FAST_STRUCTURAL_CONCURRENCY — structural commands run at once (default 3)
 *   CI_FAST_STRUCTURAL_LANES — only|skip the lanes coverage pytest (its own
 *     matrix job), or only:<group> for one leg (LANES_COVERAGE_GROUP_COMMANDS)
 *   CI_FAST_STRUCTURAL_SHARD — "k/n" (1-based) runs only shard k of the
 *     structural command pool (ci-fast (structural core) matrix); unset runs
 *     the whole pool. Invalid values fail closed.
 *   CI_FAST_STRUCTURAL_ABORT_STATUS_FILE — background cheap-lane exit status;
 *     non-zero stops starting structural commands (fail-fast)
 */
import {
  LANES_COVERAGE_FLOORS,
  LANES_PYTEST_SHARDS,
  lanesCoverageGroupCommands,
  lanesCoverageRun,
  selectStructuralShard,
} from './lib/ci-structural-shards.mjs';
import { laneNote, runLaneProcess } from './lib/ci-typecheck-lane-process.mjs';
import { shouldOverlapTypecheckLanes } from './lib/ci-typecheck-overlap.mjs';
import {
  annotateRunnerKillFailures,
  captureTypecheck,
  compilerTimer,
  detectRunnerKillsInLanes,
  timeSlowPackagesAlone,
  typecheckWorkLane,
  withWorkCount,
} from './lib/ci-typecheck-telemetry.mjs';

export {
  escapeAnnotationMessage,
  escapeAnnotationProperty,
} from './lib/ci-fast-annotations.mjs';
export {
  LANES_COVERAGE_FLOORS,
  LANES_COVERAGE_GROUP_SHARDS,
  LANES_PYTEST_FILES,
  LANES_PYTEST_SHARDS,
  LANES_RETRY_FUNCTION,
  LANES_RUNNER_BUCKETS,
  lanesReceiptRanSuite,
  selectStructuralShard,
} from './lib/ci-structural-shards.mjs';

export { orderSourceGuardsByFailureRate } from './lib/source-guard-order.mjs';

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  runSourceGuardPoolCli,
  runSourceGuards,
} from './lib/ci-source-guard-pool.mjs';

export {
  expandSourcePoolEntries,
  mergedWithBasePoolConcurrency,
  runSourceGuardPool,
  runSourceGuards,
  sourceGuardConcurrency,
  sourceGuardLocks,
} from './lib/ci-source-guard-pool.mjs';
export {
  DESIGN_CI_JUDGE_VITEST_MARKER,
  DESIGN_CI_JUDGE_VITEST_PATHS,
  filterMergedWithBasePoolEntries,
  MERGED_WITH_BASE_POOL_CONCURRENCY,
  MERGED_WITH_BASE_POOL_LONG_POLES,
  SCREEN_CERTIFICATION_TEST_MARKER,
  SCREEN_CERTIFICATION_TEST_PATHS,
} from './lib/merged-with-base-pool-config.mjs';

import { selectDesignConformanceChecks } from './design-conformance-paths.mjs';
import { isInvariantScannedPath } from './invariants/scanned-paths.mjs';
import { readCiContext } from './lib/ci-context.mjs';
import {
  annotateLaneFailure,
  commandLabel,
  excerpt,
  isLaneInfrastructureFailure,
  laneFailureExcerpt,
  structuralFailureExcerpt,
} from './lib/ci-failure-excerpts.mjs';
import {
  changedFiles,
  changedFilesBase,
  filesBetween,
  immutableLaneBase,
  mergeGroupDiffBase,
  resolveCiFastLaneSelection,
  selectCiFastLaneShard,
  typecheckEnvironment,
} from './lib/ci-fast-lane-shard.mjs';
import { parseSkipLaneIds } from './lib/ci-fast-skip-lanes.mjs';
import {
  affectsJovieTypecheck,
  affectsWebTestTypecheck,
  classifyCiRepoLanes,
} from './lib/ci-repo-lanes.mjs';
import { STRUCTURAL_PYTEST_FILES } from './lib/ci-structural-pytest-files.mjs';
import { GUARDRAIL_OPERATIONS_TESTS } from './lib/guardrail-operations-tests.mjs';
import { MERGED_WITH_BASE_POOL_CONCURRENCY } from './lib/merged-with-base-pool-config.mjs';
import { PRODUCT_SOURCE_GUARDS } from './lib/product-source-guards.mjs';
import { scriptContractNodeArgs } from './lib/script-contract-node-args.mjs';
import { orderSourceGuardsByFailureRate } from './lib/source-guard-order.mjs';
import {
  discoverScriptContracts,
  testsAffectedBy,
} from './lib/test-file-dependencies.mjs';
import { TEST_PLANNER_CONTRACT_TESTS } from './lib/test-planner-contract-tests.mjs';
import { WEB_SOURCE_READ_GUARD_INPUTS } from './lib/web-source-read-tests.mjs';
import { WORK_COUNT_ARGS } from './lib/web-test-typecheck-diagnostics.mjs';

export {
  extractDiagnosticLines,
  extractFailureIdentities,
  failureAnnotationMessage,
  laneFailureExcerpt,
  stripGitFetchNoise,
} from './lib/ci-failure-excerpts.mjs';
export {
  affectsWebTestTypecheck,
  changedFiles,
  changedFilesBase,
  mergeGroupDiffBase,
  typecheckEnvironment,
};

export const WEB_TESTS_TYPECHECK_COMMAND =
  'pnpm --filter=@jovie/web run typecheck:tests';

export const WEB_STORIES_TYPECHECK_COMMAND =
  'pnpm --filter=@jovie/web run typecheck:stories';

export const DELIVERY_CONTROLLER_COVERAGE_ARGS = Object.freeze([
  '--test',
  '--experimental-test-coverage',
  '--test-coverage-include=scripts/backlog-orchestrator/delivery-state-machine.mjs',
  '--test-coverage-include=scripts/backlog-orchestrator/no-unattended-red.mjs',
  '--test-coverage-lines=89',
  '--test-coverage-branches=78',
  '--test-coverage-functions=95',
  'scripts/backlog-orchestrator/__tests__/delivery-state-machine.test.mjs',
  'scripts/backlog-orchestrator/__tests__/no-unattended-red.test.mjs',
]);
export const DELIVERY_CONTROLLER_COVERAGE_COMMAND = `node ${DELIVERY_CONTROLLER_COVERAGE_ARGS.join(' ')}`;

export const OFFLINE_FAILURE_COVERAGE_COMMAND =
  'pnpm exec vitest run --config scripts/vitest.config.mts lib/__tests__/rolling-ci-failure-disposition.test.mjs --maxWorkers=1 --coverage --coverage.include="$PWD/scripts/lib/rolling-ci-failure-disposition.mjs" --coverage.reporter=text --coverage.reporter=json --coverage.reportsDirectory="${RUNNER_TEMP:-/tmp}/jovie-offline-failure-coverage" --coverage.thresholds.perFile=true --coverage.thresholds.lines=100 --coverage.thresholds.statements=100 --coverage.thresholds.functions=100 --coverage.thresholds.branches=95';
export const MARKETING_CERTIFICATION_COMMAND =
  'pnpm --filter @jovie/web exec vitest run --config=vitest.config.mts "app/(marketing)/youtube-thumbnails/YoutubeThumbnailsLanding.test.tsx" components/homepage/HomepageNoScriptContent.test.tsx components/marketing/MarketingHero.test.tsx tests/unit/home/HomepageCertifiedSections.test.tsx tests/unit/home/HomepageEditorialHero.test.tsx tests/unit/marketing/component-registry.test.ts tests/unit/marketing/landing-page-grammar.test.ts tests/unit/marketing/recipe-manifest.test.ts tests/unit/marketing/route-health-contract.test.ts tests/unit/marketing/truthful-product-visuals.test.ts components/site/PublicPageShell.test.tsx --coverage.enabled --coverage.provider=v8 --coverage.include=data/marketing/componentRegistry.ts --coverage.include=data/marketing/landingPageGrammar.ts --coverage.include=data/marketing/routeManifest.ts --coverage.include=data/marketing/sections.ts --coverage.include=components/marketing/MarketingHero.tsx --coverage.thresholds.perFile=true --coverage.thresholds.lines=80 --coverage.thresholds.statements=80 --coverage.thresholds.branches=75 --coverage.thresholds.functions=75';
export const CERTIFICATION_KERNEL_COMMAND =
  'pnpm --filter @jovie/web exec vitest run --config=vitest.config.mts tests/unit/agent-os/certification.test.ts --coverage.enabled --coverage.provider=v8 --coverage.include=lib/agent-os/certification.ts --coverage.thresholds.lines=94 --coverage.thresholds.statements=93 --coverage.thresholds.branches=84 --coverage.thresholds.functions=96';
export const ACQUISITION_CERTIFICATION_COMMAND =
  'pnpm --filter @jovie/web exec vitest run --config=vitest.config.mts --pool=forks --maxWorkers=1 lib/acquisition/certification-store.test.ts lib/agent-os/certification-adapter.test.ts lib/acquisition/learning-feedback.test.ts lib/acquisition/learning-feedback-safety.test.ts --coverage.enabled --coverage.provider=v8 --coverage.include=lib/acquisition/learning-feedback.ts --coverage.include=lib/acquisition/certification-store.ts --coverage.include=lib/agent-os/certification-cas.ts --coverage.include=lib/agent-os/certification-adapter.ts --coverage.thresholds.perFile=true --coverage.thresholds.lines=90 --coverage.thresholds.statements=85 --coverage.thresholds.branches=80 --coverage.thresholds.functions=90 --coverage.reportsDirectory=coverage/jov-5603-acquisition';
export const CODEX_BOOTSTRAP_COVERAGE_COMMAND =
  'node --test --experimental-test-coverage --test-coverage-include=scripts/codex-cloud-setup.mjs --test-coverage-lines=90 --test-coverage-branches=90 --test-coverage-functions=100 scripts/codex-cloud-setup.test.mjs';

export const BILLING_PROVENANCE_COVERAGE_COMMAND =
  'pnpm --filter @jovie/web exec vitest run --config=vitest.config.mts tests/unit/lib/entitlements/creator-plan.test.ts tests/unit/lib/entitlements.server.test.ts tests/unit/lib/stripe/customer-sync.billing-info.test.ts tests/unit/lib/stripe/customer-sync.queries.test.ts lib/stripe/test-price-contract.test.ts --coverage.enabled --coverage.provider=v8 --coverage.include=lib/entitlements/creator-plan.ts --coverage.include=lib/entitlements/server.ts --coverage.include=lib/stripe/customer-sync/billing-info.ts --coverage.include=lib/stripe/test-price-contract.ts --coverage.reportsDirectory="${RUNNER_TEMP:-/tmp}/jovie-billing-provenance-coverage" --coverage.reporter=text --coverage.reporter=json --coverage.reporter=lcov --coverage.thresholds.perFile=true --coverage.thresholds.lines=90 --coverage.thresholds.statements=90 --coverage.thresholds.branches=70 --coverage.thresholds.functions=80';
export const FAN_SEND_SAFETY_COVERAGE_COMMAND =
  'pnpm --filter @jovie/web exec vitest run --config=vitest.config.mts --hookTimeout=30000 tests/lib/notifications/service.test.ts tests/lib/notifications/trial-fan-quota.test.ts tests/unit/api/cron/send-release-notifications.test.ts tests/unit/api/cron/schedule-release-notifications.test.ts tests/unit/lib/entitlements-state-transitions.test.ts tests/unit/lib/entitlements.server.test.ts tests/unit/lib/entitlements/creator-plan.test.ts tests/unit/lib/stripe/customer-sync.billing-info.test.ts tests/unit/lib/stripe/customer-sync.queries.test.ts --coverage.enabled --coverage.provider=v8 --coverage.include=app/api/cron/send-release-notifications/route.ts --coverage.include=lib/entitlements/creator-plan.ts --coverage.include=lib/entitlements/server.ts --coverage.include=lib/notifications/quota.ts --coverage.include=lib/notifications/service.ts --coverage.include=lib/stripe/customer-sync/billing-info.ts --coverage.include=lib/stripe/customer-sync/types.ts --coverage.reportsDirectory="${RUNNER_TEMP:-/tmp}/jovie-fan-send-safety-coverage" --coverage.reporter=text --coverage.reporter=json --coverage.reporter=lcov --coverage.thresholds.lines=70 --coverage.thresholds.statements=70 --coverage.thresholds.branches=60 --coverage.thresholds.functions=70';
/** Customer-facing copy surfaces gated by @jovie/copy (policy: canon/VOICE.md). */
export const COPY_GATE_PATHS = Object.freeze([
  'apps/web/content/**',
  'apps/web/data/*Copy.ts',
  'apps/web/lib/email/templates/**',
  'apps/web/lib/chat/onboarding-script/**',
  // Hand-written copy in page and component JSX (JOV copy-gaps): not only registered modules.
  'apps/web/app/**/*.tsx',
  'apps/web/components/**/*.tsx',
]);
export const COPY_GATE_COMMAND =
  'pnpm copy:check --diff-base origin/main $(git diff --name-only origin/main...HEAD)';

/**
 * Guards that read their inputs from disk instead of importing them. PR CI
 * picks web unit tests by import graph (Exact-head Coverage `--changed`) and
 * the structural lane by path pattern, so none of these ran on the source PR
 * that fed them a bad input; the merge queue found each one instead:
 * - ci-schedule-inventory reads every top-level workflow and no CI command
 *   ran it at all (#18703 landed a cron workflow without `# clock-class:`).
 * - node-environment-files reads the node test list and every listed test
 *   file, but only runs in the structural lane's tests/unit/ci directory run.
 * - static-revalidate-policy walks marketing routes and the download page's
 *   whole local import graph, but only runs in web Unit Tests.
 * Each runs here when the diff touches a file it reads. `prOnly` guards
 * already run in every web merge group and push, so they run on PRs only.
 */
/** Repo-wide web unit guards; see runMergeGroupGuards. */
export const MERGE_GROUP_GUARDS_COMMAND =
  'pnpm --filter @jovie/web exec vitest run --config=vitest.config.mts tests/unit/design-system tests/unit/analytics-metrics-layer-guard.test.ts tests/unit/marketing/locked-pen-chrome-contract.test.ts';

/**
 * Cheap static scans (measured 0.5-10s each on 2026-10-25, ~30s together) that
 * the structural lane runs in merge groups. They also run on every PR, merged
 * with base, by the 'merged-with-base-invariants' source guard, so a PR that is
 * green alone but trips a scan once combined fails before enqueue. A new bare
 * pnpm/node scan added to the structural lane must be listed here or in
 * STRUCTURAL_STATIC_SCAN_EXEMPT (scripts/lib/__tests__/ci-structural-inventory.test.mjs).
 */
export const PR_CHEAP_SCAN_COMMANDS = Object.freeze([
  'pnpm next:proxy-guard',
  'pnpm tailwind:check',
  'pnpm --filter=@jovie/web run lint:no-native-dialogs',
  'pnpm --filter=@jovie/web run lint:seo',
  'pnpm --filter=@jovie/web run lint:contrast-ratchet',
  'pnpm design:shared-ui-visual-arbitrary:check',
  'pnpm design:overlay-layers:check',
  'pnpm design:no-dead-ends:check',
  'pnpm component-ship-gate',
  'pnpm screen-registration-gate',
  'pnpm ci:harness:check',
  'pnpm ci:incident-contract:validate',
  'pnpm ci:branching-guard:validate',
  'pnpm ci:merge-queue:check',
  'pnpm ci:typecheck-gate-guard',
  'pnpm doc:freshness:check',
  'node .github/scripts/quarantine-ledger.mjs validate',
]);

/** Static-looking structural commands that deliberately stay merge-group-only. */
export const STRUCTURAL_STATIC_SCAN_EXEMPT = Object.freeze({
  'pnpm invariants:check':
    'run on the PR merged with base by merged-with-base-invariants (~88s)',
  'pnpm ci:control:test': 'control-plane suite, ~40s; merge-group only',
});

/** Short, stable pool id for a scan command. */
function mergedBasePoolId(command) {
  return command
    .replace(/^pnpm (?:--filter(?:=| )\S+ )?/u, '')
    .replace(/^run /u, '')
    .replace(/^node \.github\/scripts\//u, '.github/scripts/')
    .trim();
}

/**
 * Pool spec for the merged-with-base guard: the design-surface scans, every
 * PR_CHEAP_SCAN_COMMANDS entry, and the `pnpm invariants:check` chain. The
 * chain entry is split into one pool entry per top-level `&&` segment at run
 * time (expandSourcePoolEntries) so the real long pole parallizes too.
 */
export const MERGED_WITH_BASE_POOL_SPEC = Object.freeze({
  concurrency: MERGED_WITH_BASE_POOL_CONCURRENCY,
  commands: Object.freeze([
    Object.freeze({
      id: 'design-surfaces',
      command: 'node scripts/invariants/design-surfaces.mjs',
    }),
    Object.freeze({
      id: 'stack-pattern-ratchet',
      command:
        'if [ -f scripts/invariants/stack-pattern-ratchet.mjs ]; then node scripts/invariants/stack-pattern-ratchet.mjs; fi',
    }),
    ...PR_CHEAP_SCAN_COMMANDS.map(command =>
      Object.freeze({ id: mergedBasePoolId(command), command })
    ),
    Object.freeze({
      id: 'invariants-check',
      command: 'pnpm invariants:check',
      splitChain: true,
    }),
  ]),
});

/** Serial setup of the merged-with-base guard (unchanged from the old chain). */
const MERGED_WITH_BASE_SETUP = Object.freeze([
  'set -euo pipefail',
  't="$(mktemp -d)"',
  'root="$PWD"',
  'git worktree add -q --detach "$t" HEAD',
  'for nm in node_modules apps/*/node_modules packages/*/node_modules workers/*/node_modules; do [ -d "$root/$nm" ] && mkdir -p "$t/$(dirname "$nm")" && ln -s "$root/$nm" "$t/$nm"; done',
  'trap \'git worktree remove --force "$t"\' EXIT',
  'cd "$t"',
  'base="${SOURCE_GUARD_TRUSTED_REF:-origin/${GITHUB_BASE_REF:-main}}"',
  'if [ -n "${SOURCE_GUARD_TRUSTED_REF:-}" ]; then [[ "$base" =~ ^[0-9a-f]{40}$ ]] || { echo "invalid source guard base"; exit 1; }; git cat-file -e "$base^{commit}"; else git fetch -q --no-tags origin "${GITHUB_BASE_REF:-main}" || true; fi',
  'git -c user.name=ci -c user.email=ci@invalid merge -q --no-edit "$base" >/dev/null 2>&1 || { echo "merge with base conflicts; skipped"; exit 0; }',
  '[ -f canon/invariants.jsonl ] || { echo "no invariant registry in this checkout; skipped"; exit 0; }',
]);

const MERGED_WITH_BASE_RUNNER_PATH = fileURLToPath(
  new URL('./ci-fast-lanes.mjs', import.meta.url)
);

/**
 * The merged-with-base guard command: identical setup, then the pool runner.
 * The spec is embedded as a quoted heredoc so the exact scan commands stay
 * readable in the guard command (the structural inventory test reads them).
 * @returns {string}
 */
function mergedWithBaseCommand() {
  const pool = [
    `cat > "$t/subpool.json" <<'JOVIE_SOURCE_GUARD_POOL'`,
    JSON.stringify(MERGED_WITH_BASE_POOL_SPEC),
    'JOVIE_SOURCE_GUARD_POOL',
    `node ${shellQuote(MERGED_WITH_BASE_RUNNER_PATH)} --run-source-guard-pool "$t/subpool.json"`,
  ].join('\n');
  return `bash -c ${shellQuote(`${MERGED_WITH_BASE_SETUP.join('; ')};\n${pool}`)}`;
}

/**
 * Body of the lanes-selftest-changed-tests guard (run under bash -c). Exported
 * so the test can assert the env and the file selection.
 */
export const LANES_SELFTEST_CHANGED_TESTS_SCRIPT = [
  'set -euo pipefail',
  'B="${GITHUB_BASE_REF:-main}"',
  't="$(mktemp -d)"',
  'git worktree add -q --detach "$t/wt" HEAD',
  'trap \'git worktree remove --force "$t/wt" >/dev/null 2>&1 || true; rm -rf "$t"\' EXIT',
  'cd "$t/wt"',
  'git fetch -q --no-tags origin "$B"',
  'base="$(git rev-parse --verify "FETCH_HEAD^{commit}")"',
  // Inspect the merged tree without creating a commit or requiring dependency-backed commit hooks.
  'git -c user.name=ci -c user.email=ci@invalid merge --no-commit --no-ff --quiet "$base" || { merge_status=$?; conflicts="$(git diff --name-only --diff-filter=U)"; if [ -n "$conflicts" ]; then echo "merge with base conflicts: $conflicts" >&2; else echo "merge with base failed (status $merge_status)" >&2; fi; exit "$merge_status"; }',
  'files="$(git diff --name-only "$base" --)"',
  'cand=""',
  // test_qualification_guard.py pins test_disk_guard.py's sha256; an unhashed edit ejected 7 merge groups (#23280), so run it.
  'for f in $files; do case "$f" in scripts/tests/test_disk_guard.py) cand="$cand $f scripts/tests/test_qualification_guard.py";; scripts/tests/test_*.py) cand="$cand $f";; scripts/lanes/lane_runner.py) ;; scripts/lanes/*.py) cand="$cand scripts/tests/test_$(basename "$f" .py).py";; esac; done',
  // The release self-test runs only LANE_TESTS (lane_runner.py); a lane_runner.py edit skips test_lane_runner.py (~90s).
  'tests=""',
  'for m in $(printf "%s\\n" $cand | sort -u); do if [ -f "$m" ] && grep -q "\\"$m\\"" scripts/lanes/lane_runner.py; then tests="$tests $m"; fi; done',
  // Any scripts/lanes/*.py edit also runs the atomic-state ratchet and UpdateTest, which stage the
  // lanes tree the way the release self-test does (#23232: a truncating state write in a new module).
  'lanes_py=0; for f in $files; do case "$f" in scripts/lanes/*.py) lanes_py=1;; esac; done',
  'extra=""',
  'if [ "$lanes_py" = 1 ]; then case " $tests " in *" scripts/tests/test_lanes_atomic_state.py "*) ;; *) tests="$tests scripts/tests/test_lanes_atomic_state.py";; esac; extra="scripts.tests.test_lane_runner.UpdateTest"; fi',
  // Worktree setup also runs in the issue runner; catch fixture and dispatch regressions before release.
  'if grep -Fxq "scripts/lanes/worktree_pool.py" <<< "$files"; then case " $tests " in *" scripts/tests/test_lane_runner.py "*) ;; *) extra="$extra scripts.tests.test_lane_runner.RunIssueTest";; esac; fi',
  // A changed release test also runs inside the staged release bundle (UpdateTest). Tests that read repo
  // files outside LANE_TESTS/RELEASE_EXTRAS (canon/automation-registry.jsonl in #23706, .github/pull_request_template.md
  // in a group ahead of #23665) pass here and in the checkout, then fail only in the merge group and eject
  // unrelated PRs. Deterministic, not a flake: shift it left so the author sees it on the PR.
  'if [ -n "${tests// /}" ]; then case " $tests $extra " in *" scripts/tests/test_lane_runner.py "*|*" scripts.tests.test_lane_runner.UpdateTest "*) ;; *) extra="$extra scripts.tests.test_lane_runner.UpdateTest";; esac; fi',
  // Read the one release inventory as data, never execute lane_runner just to select tests.
  // Shipped JS/TS edits otherwise skip this guard and first fail inside the native queue.
  `release_closure="$(python3 -c ${shellQuote(
    [
      'import ast,sys',
      'from pathlib import Path',
      'tree=ast.parse(Path("scripts/lanes/lane_runner.py").read_text())',
      'extras=next(ast.literal_eval(n.value) for n in tree.body if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=="RELEASE_EXTRAS" for t in n.targets))',
      'assert isinstance(extras,list) and all(isinstance(p,str) for p in extras)',
      'changed=set(sys.argv[1].splitlines())',
      'print(int(bool(changed.intersection(extras)) or any(p.startswith("scripts/lanes/") for p in changed)))',
    ].join('; ')
  )} "$files")"`,
  'if [ "$release_closure" = 1 ]; then case " $tests " in *" scripts/tests/test_lane_runner.py "*) ;; *) extra="$extra scripts.tests.test_lane_runner.ReleaseImportClosureTest";; esac; fi',
  '[ -n "${tests// /}$extra" ] || { echo "no changed release self-test lanes tests"; exit 0; }',
  'mkdir -p "$t/state/home"',
  'echo "release self-test env (LANES_SELFTEST=1) on:$tests $extra"',
  'LANES_SELFTEST=1 LANES_STATE="$t/state" HOME="$t/state/home" python3 -m unittest -q $tests $extra',
].join('; ');

export const SOURCE_GUARDS = Object.freeze([
  Object.freeze({
    id: 'capacity-forecast',
    command: [
      'capacity_python=python3',
      'if ! python3 -c "import coverage" 2>/dev/null; then capacity_env="$(mktemp -d "${RUNNER_TEMP:-/tmp}/jovie-capacity-python.XXXXXX")" && python3 -m venv "$capacity_env" && "$capacity_env/bin/python" -m pip install --quiet --require-hashes -r .github/requirements/pytest.txt || exit 1; capacity_python="$capacity_env/bin/python"; fi',
      'COVERAGE_FILE="${RUNNER_TEMP:-/tmp}/jovie-capacity-forecast.coverage" "$capacity_python" -m coverage run --branch -m unittest scripts.tests.test_capacity_forecast scripts.tests.test_capacity_collectors scripts.tests.test_neon_collector && COVERAGE_FILE="${RUNNER_TEMP:-/tmp}/jovie-capacity-forecast.coverage" "$capacity_python" -m coverage report --include="*/scripts/capacity/forecast.py,*/scripts/capacity/collectors.py" --show-missing --fail-under=60',
    ].join('; '),
    inputs:
      /^(?:scripts\/capacity\/(?:forecast|collectors)\.py|scripts\/tests\/test_(?:capacity_forecast|capacity_collectors|neon_collector)\.py|ops\/registry\/capacity-resources\.json|scripts\/ci-fast-lanes\.mjs)$/u,
    prOnly: false,
  }),
  Object.freeze({
    id: 'native-design-system',
    command:
      'node apps/ios/scripts/native-design-system.mjs && node --test --experimental-test-coverage --test-coverage-include=apps/ios/scripts/native-design-system.mjs --test-coverage-include=apps/ios/scripts/native-design-system-motion.mjs --test-coverage-include=apps/ios/scripts/native-design-system-action-button.mjs --test-coverage-lines=95 --test-coverage-branches=90 --test-coverage-functions=95 apps/ios/scripts/native-design-system.test.mjs apps/ios/scripts/native-design-system-motion.test.mjs apps/ios/scripts/native-design-system-action-button.test.mjs && node scripts/invariants/native-spacing-scale.mjs',
    inputs:
      /^(?:apps\/ios\/|apps\/web\/design\/ziawi-color-sot\.json$|apps\/web\/styles\/design-system\.css$|packages\/ui\/atoms\/button-contract\.ts$|scripts\/invariants\/native-spacing-scale)/u,
    prOnly: false,
  }),
  ...PRODUCT_SOURCE_GUARDS,
  Object.freeze({
    id: 'artist-launch-contract',
    command:
      'node scripts/artist-launch-contract.mjs --check && node --test --test-isolation=none scripts/artist-launch-contract.test.mjs',
    inputs:
      /^(?:apps\/web\/app\/|apps\/web\/components\/features\/(?:dashboard\/organisms\/|profile\/)|docs\/product\/(?:artist-launch-|generated\/artist-launch-inventory\.json$)|scripts\/artist-launch-|scripts\/ci-fast-lanes\.mjs$)/u,
    prOnly: false,
  }),
  Object.freeze({
    // JOV-14474: every chat tool and core mutation names an outcome check.
    // apps/web/app/ is an input because touching a gap's entry point fails.
    // No fetch: a --depth=1 fetch re-shallowed CI's unshallowed checkout.
    id: 'outcome-coverage',
    command:
      'node scripts/outcome-coverage.mjs --check && node --test scripts/outcome-coverage.test.mjs scripts/outcome-coverage-cli.test.mjs scripts/lib/__tests__/outcome-results.test.mjs && node scripts/golden-path-funnel.mjs --check && node --test scripts/golden-path-funnel.test.mjs',
    inputs:
      /^(?:apps\/web\/app\/|apps\/web\/lib\/chat\/chat-tool-inventory\.ts$|docs\/product\/(?:outcome-coverage\.json$|golden-path-funnel(?:-baseline)?\.json$|generated\/artist-launch-inventory\.json$)|docs\/pen-stills\/golden-path\/(?:manifest|step-scope)\.json$|apps\/web\/lib\/(?:analytics\/signup-funnel|server-analytics-allowlist|flags\/(?:contracts|code-flags|discoverability-defaults))\.ts$|apps\/web\/tests\/(?:e2e|integration)\/|scripts\/(?:outcome-coverage|golden-path-funnel|lib\/outcome-)|scripts\/ci-fast-lanes\.mjs$)/u,
    prOnly: false,
  }),
  Object.freeze({
    // Compliance: no third-party tracker component on routes where people type
    // (CIPA wiretap exposure). Canon: gbrain decisions/company/privacy-tracking-compliance-guidelines-2026-10-31.
    id: 'privacy-input-route-trackers',
    command:
      'node --test --test-isolation=none scripts/compliance/input-page-trackers.test.mjs',
    inputs:
      /^(?:apps\/web\/app\/|apps\/web\/components\/features\/tracking\/|scripts\/compliance\/|scripts\/ci-fast-lanes\.mjs$)/u,
    prOnly: false,
  }),
  Object.freeze({
    // Compliance loop: privacy rules with negative controls and the tracker
    // registry shape. The input-route tracker guard stays its own source guard.
    id: 'privacy-compliance',
    command:
      'node --test --test-isolation=none scripts/compliance/privacy-rules.test.mjs',
    inputs:
      /^(?:apps\/web\/app\/|apps\/web\/components\/features\/tracking\/|apps\/web\/content\/legal\/|canon\/privacy\/|scripts\/compliance\/|scripts\/ci-fast-lanes\.mjs$)/u,
    prOnly: false,
  }),
  Object.freeze({
    id: 'artist-profile-conformance',
    // Source Validation loads this module from trusted main; older heads may lack these files.
    command: `node ${shellQuote(fileURLToPath(new URL('./artist-profile-conformance.mjs', import.meta.url)))} && node --test --test-isolation=none ${shellQuote(fileURLToPath(new URL('./artist-profile-conformance.test.mjs', import.meta.url)))}`,
    inputs:
      /^(?:apps\/web\/lib\/|scripts\/(?:artist-profile-conformance|ci-fast-lanes))/u,
    prOnly: false,
  }),
  Object.freeze({
    // The repo-wide design-system, metrics-layer and locked Pen chrome guards (~42s) ran only in ci-fast, i.e. merge groups: group pr-21458
    // (2026-10-13) was ejected because a PR added text-destructive to
    // OutboundRail.tsx and tripped destructive-red-drift-ratchet. Any web change can trip them.
    id: 'merge-group-unit-guards',
    command: MERGE_GROUP_GUARDS_COMMAND,
    inputs: /^(?:apps\/web\/(?!tests\/e2e\/)|packages\/ui\/)/u,
    prOnly: true,
  }),
  Object.freeze({
    id: 'ci-schedule-inventory',
    command:
      'pnpm exec vitest --root scripts --config vitest.config.mts run lib/__tests__/ci-schedule-inventory.test.mjs',
    inputs:
      /^(?:\.github\/workflows\/[^/]+\.ya?ml|scripts\/lib\/(?:ci-schedule-inventory\.mjs|__tests__\/ci-schedule-inventory\.test\.mjs))$/u,
    prOnly: false,
  }),
  Object.freeze({
    // JOV-17978: a job whose if: needs an event its workflow never starts on
    // is skipped on every run and reads as fine (ci-pen-diff, Nov 8 to Dec 23).
    id: 'dead-event-jobs',
    command:
      'node scripts/invariants/dead-event-jobs.mjs check && cd scripts && node --test invariants/dead-event-jobs.test.mjs',
    inputs:
      /^(?:\.github\/workflows\/[^/]+\.ya?ml|scripts\/invariants\/dead-event-jobs[.\w-]*|scripts\/ci-fast-lanes\.mjs)$/u,
    prOnly: true,
  }),
  Object.freeze({
    // Every GitHub cron, Vercel cron and lanes clock needs a live entry in
    // canon/automation-registry.jsonl (Tim 2026-10-20: all automation registered,
    // measured and auditable), and the dead-man liveness contract stays green.
    id: 'automation-registry',
    command:
      'node --test --experimental-test-coverage --test-coverage-include=scripts/installation-budget-sentinel.mjs --test-coverage-lines=95 --test-coverage-branches=90 --test-coverage-functions=100 scripts/installation-budget-sentinel.test.mjs && pnpm exec vitest --root scripts --config vitest.config.mts run lib/__tests__/automation-registry.test.mjs scripts/lib/__tests__/automation-liveness*.test.mjs lib/__tests__/red-monitor-owner-gate.test.mjs lib/__tests__/workers-inventory.test.mjs',
    inputs:
      /^(?:\.github\/workflows\/[^/]+\.ya?ml|(?:apps\/[^/]+\/)?vercel\.json|workers\/[^/]+\/wrangler[\w.-]*\.(?:toml|jsonc?)|scripts\/lanes\/continuity_clock\.py|\.github\/actions\/report-outcome\/|canon\/(?:automation-registry\.jsonl|monitor-incidents\.jsonl|deployed-workers\.json|schedulers\.json|outcome-coverage-baseline\.json)|scripts\/(?:automation-liveness\.mjs|installation-budget-sentinel(?:\.test)?\.mjs|remediation-signal-intake\.mjs)|scripts\/lib\/(?:automation-registry\.mjs|automation-workflow-observation\.mjs|github-json-read\.mjs|red-monitor-owner-gate\.mjs|workers-inventory\.mjs|outcome-coverage\.mjs|remediation-recurrence\.mjs|outcome-sweep\.mjs|remediation-signal\.mjs|ci-trigger-registry\.mjs|__tests__\/(?:automation-(?:registry|liveness[\w-]*)|red-monitor-owner-gate|workers-inventory)\.test\.mjs))/u,
    prOnly: false,
  }),
  Object.freeze({
    // Growth loop registry + experiment ledger (Tim 2026-10-26): malformed
    // entries, outbound/paid loops without Tim approval, duplicate sources and bad tactics fail.
    id: 'growth-registry',
    command:
      'pnpm exec vitest --root scripts --config vitest.config.mts run lib/__tests__/growth-activation.test.mjs lib/__tests__/growth-loop-contract.test.mjs lib/__tests__/growth-registry.test.mjs lib/__tests__/growth-tactics.test.mjs',
    inputs:
      /^(?:canon\/growth-(?:loops|experiments|tactics)\.jsonl|canon\/growth-tactic-sources\.json|docs\/growth\/TACTICS\.md|scripts\/growth-tactics\.mjs|scripts\/lib\/(?:growth-(?:registry|tactics)\.mjs|__tests__\/growth-(?:registry|tactics)\.test\.mjs))$/u,
    prOnly: false,
  }),
  Object.freeze({
    // Shared outcome-verifier contract (false-green class, JOV-9625): every
    // known-bad sample and every failure string /api/chat emits must be
    // rejected; coverage floors keep the verifier itself fully exercised.
    id: 'outcome-verifier',
    command:
      'pnpm exec vitest --root scripts --config vitest.config.mts run --coverage --coverage.include=lib/outcome-verifier.mjs --coverage.reporter=text --coverage.reportsDirectory="${RUNNER_TEMP:-/tmp}/jovie-outcome-verifier-coverage" --coverage.thresholds.lines=100 --coverage.thresholds.functions=100 --coverage.thresholds.branches=90 lib/__tests__/outcome-verifier.test.mjs lib/__tests__/ship-verify-receipt.test.mjs lib/__tests__/skills-verify-outcome.test.mjs',
    inputs:
      /^(?:scripts\/lib\/(?:outcome-verifier\.mjs|__tests__\/(?:outcome-verifier|ship-verify-receipt|skills-verify-outcome)\.test\.mjs)|apps\/web\/app\/api\/chat\/(?:route|onboarding-handler)\.ts|apps\/web\/lib\/rate-limit\/limiters\.ts|scripts\/ship-verify\.mjs|\.agents\/skills\/gstack\/(?:canary|land-and-deploy|qa-only|ship|investigate)\/SKILL\.md(?:\.tmpl)?|\.claude\/skills\/qa(?:-swarm)?\/SKILL\.md|scripts\/ci-fast-lanes\.mjs)$/u,
    prOnly: false,
  }),
  Object.freeze({
    id: 'synthetic-canary-liveness',
    command:
      'pnpm exec vitest --root scripts --config vitest.config.mts run --coverage --coverage.include=synthetic-canary-liveness.mjs --coverage.reporter=text --coverage.reportsDirectory="${RUNNER_TEMP:-/tmp}/jovie-synthetic-canary-coverage" --coverage.thresholds.lines=90 --coverage.thresholds.branches=85 --coverage.thresholds.functions=90 lib/__tests__/synthetic-canary-liveness.test.mjs lib/__tests__/synthetic-canary-catchup.test.mjs',
    inputs:
      /^(?:\.github\/workflows\/(?:automation-liveness|synthetic-monitoring)\.yml|scripts\/synthetic-canary-liveness\.mjs|scripts\/synthetic-canary-catchup\.mjs|scripts\/lib\/__tests__\/synthetic-canary-liveness\.cases\.mjs|scripts\/lib\/__tests__\/synthetic-canary-liveness\.test\.mjs|scripts\/lib\/__tests__\/synthetic-canary-catchup\.test\.mjs|scripts\/ci-fast-lanes\.mjs)$/u,
    prOnly: false,
  }),
  Object.freeze({
    id: 'node-environment-files',
    command:
      'pnpm --filter @jovie/web exec vitest run --config=vitest.config.ci-contracts.mts tests/unit/ci/node-environment-files.test.ts tests/unit/ci/happy-dom-environment-files.test.ts tests/unit/ci/node-environment-dom-free-admission.test.ts',
    // The lists, shared scan module, admission baseline, and pinned setup/config files.
    inputs:
      /^apps\/web\/(?:.+\.test\.[cm]?[jt]s|tests\/(?:node-environment-dom-free-off-node-baseline\.json|node-environment-dom-scan\.ts|node-environment-files\.json|happy-dom-environment-files\.json|setup-optimized\.ts)|vitest\.config\.fast\.mts)$/u,
    prOnly: true,
  }),
  Object.freeze({
    id: 'playbook-authoring',
    command:
      'pnpm --filter @jovie/web run playbooks:validate && pnpm --filter @jovie/web run playbooks:compile && pnpm --filter @jovie/web exec vitest run lib/playbooks/compile.test.ts lib/playbooks/growth-governance.test.ts lib/playbooks/register.test.ts tests/unit/lib/playbooks/schema.test.ts lib/launch/growth-preparation.test.ts',
    inputs:
      /^(?:docs\/playbooks\/[^/]+\.playbook\.md|apps\/web\/(?:lib\/playbooks\/|scripts\/(?:validate|compile)-playbooks\.ts|lib\/launch\/growth-preparation))/u,
    prOnly: false,
  }),
  Object.freeze({
    id: 'public-command-openapi',
    command:
      'pnpm --filter @jovie/web exec vitest run --config=vitest.config.mts tests/unit/api/v1/public-command-openapi.test.ts app/api/agents/creator-lookup/route.test.ts app/api/agents/feedback/route.test.ts app/api/agents/profiles/route.test.ts',
    // The contract spans the web document and the CLI/MCP command registry.
    inputs:
      /^(?:apps\/web\/(?:app\/(?:api\/(?:agents\/|music\/mcp\/|v1\/openapi\.json\/)|openapi\.json\/)|lib\/(?:api\/|music-resolver\/public-(?:read|schemas)\.ts$)|tests\/(?:unit\/api\/v1\/[^/]*openapi[^/]*\.test\.ts|utils\/public-openapi\.ts)$)|packages\/jovie-cli\/src\/)/u,
    prOnly: true,
  }),
  Object.freeze({
    id: 'static-revalidate-policy',
    command:
      'pnpm --filter @jovie/web exec vitest run --config=vitest.config.mts tests/unit/marketing/static-revalidate-policy.test.ts',
    // `@/` and relative imports reach any non-test apps/web source.
    inputs:
      /^apps\/web\/(?:tests\/unit\/marketing\/static-revalidate-policy\.test\.ts|(?!tests\/)(?!.*\.(?:test|spec)\.[cm]?[jt]sx?$).+)$/u,
    prOnly: true,
  }),
  Object.freeze({
    // Art-direction ratchets (one accent, hue, plates, surface media, hero
    // scroll, shadow vision judges). prOnly: merge groups run the same
    // checks via web unit tests. Any component diff runs it (empty affordance).
    // The glob wires every art-direction and taste-critic unit test, incl. later ones.
    // Every public route group is an input (container width scans them all).
    id: 'art-direction',
    command:
      'node scripts/invariants/art-direction/run.mjs && node --test scripts/invariants/art-direction/*.test.mjs scripts/vision/taste-*.test.mjs',
    inputs:
      /^(?:scripts\/vision\/taste-|docs\/marketing\/ART_DIRECTION_BIBLE\.md$|apps\/web\/app\/\([^/()]+\)\/|apps\/web\/components\/|apps\/web\/public\/assets\/generated\/|docs\/design-system\/taste-labels\/|apps\/web\/styles\/design-system\.css$|apps\/web\/data\/marketing\/imageColorPolicy\.ts$|design\.tokens\.json$|docs\/design-system\/motion-effects\.json$|apps\/web\/styles\/|packages\/ui\/|scripts\/invariants\/art-direction\/)/u,
    prOnly: true,
  }),
  Object.freeze({
    // Tim 2026-10-22 21:00 PT: no ICP-specific language on the homepage and
    // general pages. Audience routes are an explicit allowlist. The recorded
    // violation set only shrinks. prOnly is false so merge groups fail closed
    // on the same guard once this command is on the trusted base.
    id: 'icp-language',
    command:
      'node scripts/invariants/icp-language/check.mjs && node --test --test-isolation=none scripts/invariants/icp-language/icp-language.test.mjs',
    inputs:
      /^(?:apps\/web\/(?:app\/(?:\(home\)|\(marketing\)|brand\/|layout\.tsx$|manifest\.ts$|llms(?:-full)?\.txt\/)|components\/(?:homepage|marketing|site|organisms|features\/home)\/|data\/|content\/|lib\/(?:config\/plan-prices\.ts$|billing\/offer-truth\.ts$))|scripts\/invariants\/icp-language\/|scripts\/ci-fast-lanes\.mjs$)/u,
    prOnly: false,
  }),
  Object.freeze({
    // Tim 2026-10-28 (JOV-9679): never give one creator type another type's
    // advice, features or vocabulary. Segment words in in-app copy come from
    // the tagged registry; the recorded violation set only shrinks.
    id: 'segment-language',
    command:
      'node scripts/invariants/segment-language/check.mjs && node --test scripts/invariants/segment-language/segment-language.test.mjs',
    inputs:
      /^(?:apps\/web\/(?:components\/(?:jovie|features\/dashboard)\/|app\/app\/|lib\/(?:chat|notifications|insights|creator)\/)|scripts\/invariants\/(?:segment-language\/|icp-language\/match\.mjs$)|scripts\/lib\/shrink-only-baseline\.mjs$|scripts\/ci-fast-lanes\.mjs$)/u,
    prOnly: false,
  }),
  Object.freeze({
    // Registry, prose drift, spelling; policy: docs/design-system/anti-slop-rules.json.
    id: 'anti-slop',
    command: `node scripts/anti-slop/run.mjs validate && node scripts/anti-slop/brand-name.mjs && node scripts/anti-slop/attribution-copy.mjs && node scripts/anti-slop/dead-doc-paths.mjs && node scripts/anti-slop/prose-ratchet.mjs && node scripts/anti-slop/design-rule-homes.mjs && node scripts/anti-slop/rulebook.mjs && node --test --test-concurrency=1 --test-isolation=none scripts/anti-slop/anti-slop.test.mjs scripts/anti-slop/rsi-prevention/contract.test.mjs scripts/anti-slop/docs-first.test.mjs scripts/anti-slop/dead-doc-paths.test.mjs scripts/anti-slop/prose-ratchet.test.mjs scripts/anti-slop/design-rule-homes.test.mjs scripts/anti-slop/surface-literals.test.mjs scripts/anti-slop/founder-feedback.test.mjs scripts/anti-slop/attribution-copy.test.mjs scripts/anti-slop/rulebook.test.mjs scripts/design/pen-draft-lint.test.mjs`,
    inputs: /./u,
    prOnly: false,
  }),
  Object.freeze({
    id: 'marketing-rounded-media', // ASR-009 rounded media, ASR-049 no grid lines, ASR-059 declarations
    command:
      'node --test scripts/invariants/art-direction/rounded.test.mjs scripts/invariants/art-direction/no-grid-lines.test.mjs scripts/design/pen-marketing-lint.test.mjs && pnpm --filter @jovie/web exec vitest run --config=vitest.config.mts tests/unit/marketing/design-rules-guards.test.ts tests/unit/marketing/editorial-imagery-doc.test.ts',
    inputs:
      /^(?:apps\/web\/app\/\((?:marketing|home)\)\/|apps\/web\/components\/(?:marketing|homepage|features\/(?:home|pricing|visibility-audit))\/|apps\/web\/components\/organisms\/(?:AboutPage|Blog|ComparisonPage|PricingRecipe|SupportPage|VoicePage)|apps\/web\/components\/site\/|apps\/web\/tests\/unit\/marketing\/art-direction\/rounded|scripts\/invariants\/art-direction\/(?:rounded|no-grid-lines)|apps\/web\/tests\/unit\/marketing\/(?:design-rules|editorial-imagery-doc|per-item-accent|cinematic-aspect|brand-casing|split-text-layout)|apps\/web\/data\/(?:[^/]*Copy|marketing\/(?:routeManifest(?:Types)?|sections))\.ts$|docs\/marketing\/ART_DIRECTION_BIBLE\.md$|scripts\/design\/pen-marketing-lint)/u,
    prOnly: true,
  }),
  Object.freeze({
    // Marketing and public pages use one boxed width and one full-bleed
    // override. New hits fail against origin/main. Every top-level route
    // group under apps/web/app is a public page root. See MKT-D18.
    id: 'marketing-container-width',
    command:
      'node --test scripts/invariants/art-direction/container-width.test.mjs',
    inputs:
      /^(?:apps\/web\/app\/\([^/()]+\)\/|apps\/web\/components\/(?:marketing|homepage|site|features\/(?:home|pay|pricing|visibility-audit))\/|apps\/web\/components\/organisms\/(?:HeaderNav|AboutPage|Blog|ComparisonPage|PricingRecipe|SupportPage|VoicePage)|apps\/web\/styles\/design-system\.css$|scripts\/invariants\/art-direction\/container-width)/u,
    prOnly: true,
  }),
  Object.freeze({
    // Breaking changes to the public OpenAPI contract (ARTIST_OPENAPI_DOCUMENT,
    // served at /api/v1/openapi.json and /openapi.json) fail closed unless the
    // PR body carries an auditable `api-breaking: <reason>` marker line. The
    // spec is rendered from source at the head and the merge base and diffed
    // with a pinned, sha-verified oasdiff binary the guard downloads itself.
    // prOnly: the marker lives in the pull_request body, which merge-group
    // and main events cannot present, so those events skip this guard.
    id: 'oasdiff-breaking-change',
    command:
      'node scripts/invariants/oasdiff-breaking-change.mjs && node --test --test-isolation=none scripts/invariants/oasdiff-breaking-change.test.mjs scripts/invariants/oasdiff-merged-tree-baseline.test.mjs',
    inputs:
      /^(?:apps\/web\/(?:lib\/api\/(?:v1\/|public-agent-openapi\.ts$)|lib\/music-resolver\/public-schemas\.ts$|app\/api\/v1\/openapi\.json\/route\.ts$|app\/openapi\.json\/route\.ts$|scripts\/render-public-openapi\.ts$)|scripts\/invariants\/oasdiff-(?:breaking-change(?:\.test)?|merged-tree-baseline\.test)\.mjs$|scripts\/lib\/openapi-comparison-base\.mjs$|scripts\/ci-fast-lanes\.mjs$)/u,
    prOnly: true,
  }),
  Object.freeze({
    // Third-party API calls go through packages/api-client / scripts/apiclient
    // (.claude/rules/external-apis.md). A new provider host, SDK client or gh
    // call in any scanned source fails here; grandfathered sites only shrink.
    id: 'external-api-guard',
    // Trusted-base copy, run against the source checkout; its contract test
    // runs with the script contracts (SCRIPT_CONTRACT_VITEST_TESTS).
    // Also runs model-id-guard (same inputs): a concrete OpenAI model id lives only in
    // ops/registry/capacity.json modelFamilies; grandfathered sites only shrink.
    // Also runs ai-call-guard (Gateway spend is tagged via apps/web/lib/ai/sdk.ts) and cost-hotpath-guard (shrink-only).
    // Also runs subscription-cli-guard: no `claude -p` / `codex exec` from automation, evals or CI
    // outside the allowlisted mesh executors (JOV-10091).
    // Also price-literal-guard (no typed `$<digits>` prices; lib/config/plan-prices.ts, JOV-10183) and
    // entitlement-gate-guard (no raw plan checks; gates use lib/entitlements/verdict.ts, canon/ENTITLEMENTS.md).
    // Also runs wall-clock-test-guard (a test pins a calendar date without controlling the clock;
    // 44 merge groups on 2026-11-10) and queue-drift-guards --check (a baseline with no combine semantic).
    // Also runs hermetic-ci-guard: live network, unpinned tools, floating runner images,
    // unprovisioned toolchains, shared temp state, unseeded randomness and dependency skew (.claude/rules/hermetic-ci.md).
    // Also runs owned-process-guard: a script that can leave a browser or server running (scripts/lib/owned-process.mjs).
    command: `node ${shellQuote(fileURLToPath(new URL('./external-api-guard.mjs', import.meta.url)))} && node ${shellQuote(fileURLToPath(new URL('./model-id-guard.mjs', import.meta.url)))} && node ${shellQuote(fileURLToPath(new URL('./metric-owners-guard.mjs', import.meta.url)))} && node ${shellQuote(fileURLToPath(new URL('./ai-call-guard.mjs', import.meta.url)))} && node ${shellQuote(fileURLToPath(new URL('./cost-hotpath-guard.mjs', import.meta.url)))} && node ${shellQuote(fileURLToPath(new URL('./subscription-cli-guard.mjs', import.meta.url)))} && node ${shellQuote(fileURLToPath(new URL('./price-literal-guard.mjs', import.meta.url)))} && node ${shellQuote(fileURLToPath(new URL('./item-address-guard.mjs', import.meta.url)))} && node ${shellQuote(fileURLToPath(new URL('./entitlement-gate-guard.mjs', import.meta.url)))} && node ${shellQuote(fileURLToPath(new URL('./wall-clock-test-guard.mjs', import.meta.url)))} && node ${shellQuote(fileURLToPath(new URL('./hermetic-ci-guard.mjs', import.meta.url)))} && node ${shellQuote(fileURLToPath(new URL('./owned-process-guard.mjs', import.meta.url)))} && node ${shellQuote(fileURLToPath(new URL('./workflow-dependency-skew-guard.mjs', import.meta.url)))} && node ${shellQuote(fileURLToPath(new URL('./lib/queue-drift-guards.mjs', import.meta.url)))} --check && python3 ${shellQuote(fileURLToPath(new URL('./lanes/model_pools.py', import.meta.url)))} check`,
    inputs:
      /(?:\.(?:ts|tsx|js|jsx|mjs|cjs|mts|cts|swift|py|sh|bash|ya?ml)$|^packages\/api-client\/providers\.json$|^apps\/web\/lib\/email\/stream-registry\.json$|^scripts\/lib\/(?:external-api-guard|mail-send-guard)\.|^scripts\/lib\/subscription-cli-guard\.json$|^scripts\/lib\/(?:item-address-guard|price-literal-guard|entitlement-gate-guard|wall-clock-test-guard|hermetic-ci-guard|cost-hotpath-guard|sparse-checkout-handwritten)\.ratchet\.json$|^(?:apps\/web\/)?vercel\.json$|^scripts\/(?:lanes|hyperagent)\/[^/]+\.json$|^scripts\/backlog-orchestrator\/config\/model-registry\.json$|^ops\/(?:models\/task-registry|registry\/capacity)\.json$|^ops\/agents\/|^canon\/metrics\.json$|^scripts\/company-guards\/metric-owners-baseline\.json$|baseline[^/]*\.json$|\.baseline\/)/u,
    prOnly: false, // metric-owners-guard: one computing owner per metric in canon/metrics.json (JOV-16610).
  }),
  Object.freeze({
    // Direct writes to core tables live only in registered domain functions
    // (.claude/rules/domain-writes.md). A new second path, or a social-link
    // writer without cache invalidation, fails here; grandfathered sites only
    // shrink. Its contract test runs with SCRIPT_CONTRACT_VITEST_TESTS.
    id: 'domain-write-guard',
    command: `node ${shellQuote(fileURLToPath(new URL('./domain-write-guard.mjs', import.meta.url)))}`,
    inputs:
      /^(?:apps\/web\/(?:app|lib|components)\/.+\.(?:ts|tsx|mts)$|apps\/web\/lib\/domain\/write-registry\.json$|scripts\/(?:lib\/)?domain-write-guard\.|scripts\/lib\/domain-write-guard\.ratchet\.gen\.json$)/u,
    prOnly: false,
  }),
  Object.freeze({
    id: 'web-source-read-tests',
    command: `node ${JSON.stringify(
      fileURLToPath(new URL('./lib/web-source-read-tests.mjs', import.meta.url))
    )}`,
    inputs: WEB_SOURCE_READ_GUARD_INPUTS,
    prOnly: true,
  }),
  Object.freeze({
    id: 'codex-bootstrap',
    command: CODEX_BOOTSTRAP_COVERAGE_COMMAND,
    inputs: /^(?:scripts\/codex-|\.codex\/|\.mcp\.json$)/u,
    prOnly: true,
  }),
  Object.freeze({
    // PRs select JS contracts from the trusted base (JOV-16231).
    id: 'script-contracts',
    command: `node ${JSON.stringify(
      fileURLToPath(
        new URL('./lib/script-contract-affected.mjs', import.meta.url)
      )
    )}`,
    inputs: /./u,
    prOnly: true,
  }),
  Object.freeze({
    // Structural-lane tests that read the tree and never ran on the source PR
    // (merge-group ejections, 2026-10-23..25: ui-story allowlist drift 5 of
    // 12 sampled structural failures, release-range-risk 3 of 12 on one PR
    // re-enqueued three times). Pull requests only: merge groups run them in
    // the structural lane already.
    id: 'ui-story-coverage-allowlist',
    command:
      'pnpm --filter @jovie/web exec vitest run --config=vitest.config.ci-contracts.mts tests/unit/ci/visual-ci-harness.test.ts',
    inputs:
      /^(?:apps\/web\/components\/|packages\/ui\/|\.github\/ui-story-coverage-policy\.json$|scripts\/ui-story-coverage-policy\.mjs$)/u,
    prOnly: true,
  }),
  Object.freeze({
    // Merged-with-base invariants. Textual merge conflicts stay on their gates.
    // Setup is unchanged (worktree, node_modules links, fetch, merge with base,
    // conflict and registry skip-outs); the scans and the invariants chain run
    // as one bounded pool with run-all semantics — same commands, same
    // fail-closed outcome, and a failure no longer hides later failures.
    id: 'merged-with-base-invariants',
    command: mergedWithBaseCommand(),
    inputs: /./u,
    prOnly: true,
  }),
  Object.freeze({
    // Changed lanes tests against the merged base. Full pytest stays merge-group.
    id: 'lanes-selftest-changed-tests',
    command: `bash -c ${shellQuote(LANES_SELFTEST_CHANGED_TESTS_SCRIPT)}`,
    // Candidate roots only; the command intersects changed paths with RELEASE_EXTRAS.
    inputs:
      /^(?:scripts\/|packages\/|ops\/registry\/|\.nvmrc$|pnpm-lock\.yaml$|apps\/web\/lib\/ai\/routing\.json$)/u,
    prOnly: true,
  }),
  Object.freeze({
    id: 'release-lineage-contracts',
    command:
      'pnpm exec vitest --root scripts --config vitest.config.mts run lib/__tests__/release-lineage-gate.test.mjs lib/__tests__/release-risk-policy.test.mjs lib/__tests__/release-range-risk.test.mjs lib/__tests__/promotion-journey-evidence.test.mjs lib/__tests__/promotion-gate-wiring.test.mjs lib/__tests__/promotion-gate-build-info.test.mjs lib/__tests__/promotion-gate-fail-fast.test.mjs lib/__tests__/release-read-token.test.mjs',
    inputs:
      /^scripts\/(?:lib\/(?:__tests__\/)?(?:release-|recheck-main-lineage|production-release|staging-|promotion-|journey-evidence)|promotion-)/u,
    prOnly: true,
  }),
  Object.freeze({
    id: 'copy-leak',
    // Trusted-base scanner/policy, checked against the PR checkout. PR Ready
    // inherits Source Validation failures; merge groups and main also run it.
    command: `node ${shellQuote(fileURLToPath(new URL('./invariants/copy-leak/check.mjs', import.meta.url)))} && node --test --test-isolation=none --experimental-test-coverage ${shellQuote(`--test-coverage-include=${fileURLToPath(new URL('./invariants/copy-leak/check.mjs', import.meta.url))}`)} --test-coverage-lines=95 --test-coverage-branches=85 --test-coverage-functions=85 ${shellQuote(fileURLToPath(new URL('./invariants/copy-leak/copy-leak.test.mjs', import.meta.url)))}`,
    inputs:
      /^(?:apps\/web\/|scripts\/invariants\/copy-leak\/|scripts\/ci-fast-lanes\.mjs$)/u,
    prOnly: false,
  }),
  Object.freeze({
    id: 'jump-policy-pin',
    command: 'cd scripts && node --test invariants/jump-policy-pin.test.mjs',
    inputs:
      /(?:^\.github\/workflows\/merge-queue-green-enroll\.yml$|^scripts\/invariants\/jump-policy-pin\.(?:json|test\.mjs)$|^scripts\/lib\/compounding-queue-jump\.mjs$|^scripts\/lib\/__tests__\/compounding-queue-jump\.test\.mjs$|^scripts\/lib\/main-red-eject\.mjs$|^scripts\/lib\/wins-ledger\.mjs$|^scripts\/lanes\/bindings\.py$|^scripts\/lanes\/priority_admission\.py$|^\.github\/MERGE_QUEUE\.md$|^canon\/MERGE_QUEUE_STEWARD\.md$)/u,
    prOnly: false,
  }),
  Object.freeze({
    // Slop-test ratchet (2026-11-15; landmine rules 2026-11-19): no new focused,
    // skipped, assertion-free, tautological, mock-only, snapshot-only, real-sleep,
    // over-mocked, mocked-subject (interfere-inc/landmines rule A) or flake-mask
    // (rules B/C: retry budgets, raised per-test timeouts) tests.
    // Existing ones are baselined per file and may only go down.
    id: 'test-hygiene',
    command:
      'node scripts/test-hygiene.mjs && node scripts/lib/__tests__/guard-test-network-guard.test.mjs && pnpm exec vitest run --config scripts/vitest.config.mts lib/__tests__/test-hygiene.test.mjs lib/__tests__/test-hygiene-scope.test.mjs',
    inputs:
      /(?:\.(?:test|spec)\.(?:ts|tsx|mjs|js)$|^scripts\/(?:test-hygiene\.mjs|lib\/(?:test-hygiene(?:-scope|-landmines)?|guard-test-network-guard)\.mjs|lib\/guard-test-network\.ratchet\.gen\.json|test-quality\/test-hygiene-baseline\.json|test-quality\/test-hygiene-landmines\.ratchet\.json|ci-fast-lanes\.mjs)$)/u,
    prOnly: false,
  }),
  Object.freeze({
    // JOV-INV-045. Trusted-base copy scans the pull request diff and fails
    // when the diff loosens a blocking gate. Pull requests only.
    id: 'gate-weakening-detector',
    // Also settled-design: a design test's "must not" line goes only with its written rule.
    command: `node ${shellQuote(fileURLToPath(new URL('./invariants/gate-weakening-detector.mjs', import.meta.url)))} && node ${shellQuote(fileURLToPath(new URL('./invariants/settled-design.mjs', import.meta.url)))}`,
    inputs: /./u,
    prOnly: true,
  }),
  Object.freeze({
    id: 'runner-routing-python',
    command: `bash ${shellQuote(fileURLToPath(new URL('./lib/source-runner-routing.sh', import.meta.url)))}`,
    inputs:
      /^(?:\.github\/(?:workflows\/[^/]+\.ya?ml|ci-harness\/(?:manifest\.json|structural-control-paths\.ere)|requirements\/pytest\.txt|scripts\/(?:detect-ci-path-changes|select-ci-structural-lane|(?:await|query)-runner-heartbeat|(?:update|reconcile)-runner-routing)\.sh)|scripts\/(?:ci-(?:fast-lanes|harness)\.mjs|lib\/(?:(?:ci-harness|ci-repo-lanes|ci-structural-pytest-files|product-lane-classifier)\.mjs|source-runner-routing\.sh)|tests\/(?:test_runner_routing\.py|fixtures\/runner-heartbeat-gh\/gh)))$/u,
    prOnly: true,
  }),
]);

/**
 * Cheap-first Source Validation order (JOV-13111). Highest historical
 * fail-probability per second runs first; every selected guard still runs.
 * Ledger: scripts/lib/source-guard-history.json. Kept in this file because
 * rolling-ci-dispatch.yml sparse-checks it by name — a new import breaks
 * that closure. A missing or invalid ledger yields null and manifest order.
 */
export const SOURCE_GUARD_HISTORY_SCHEMA = 'jovie.source-guard-history/v1';
const SOURCE_GUARD_HISTORY_URL = new URL(
  './lib/source-guard-history.json',
  import.meta.url
);

/** Entries, or null when the ledger is missing, unreadable, or off-schema. */
export function loadSourceGuardHistory(
  read = path => readFileSync(path, 'utf8')
) {
  try {
    const parsed = JSON.parse(read(SOURCE_GUARD_HISTORY_URL));
    if (
      parsed?.schema !== SOURCE_GUARD_HISTORY_SCHEMA ||
      !parsed.entries ||
      typeof parsed.entries !== 'object' ||
      Array.isArray(parsed.entries)
    )
      return null;
    return parsed.entries;
  } catch {
    return null;
  }
}

/**
 * @param {string} event GITHUB_EVENT_NAME ('' locally)
 * @param {readonly string[] | null} changed changed paths; null = unreadable
 * @returns {Array<(typeof SOURCE_GUARDS)[number]>}
 */
export function selectSourceGuards(event, changed) {
  return orderSourceGuardsByFailureRate(
    SOURCE_GUARDS.filter(guard => {
      if (guard.prOnly && event !== 'pull_request' && event !== '')
        return false;
      // Manual, local, and unreadable or empty diffs fail closed onto the guard.
      if (event === 'workflow_dispatch' || event === '' || !changed?.length) {
        return true;
      }
      return changed.some(file => guard.inputs.test(file));
    }),
    loadSourceGuardHistory()
  );
}
export const SOURCE_GUARDS_COMMAND = SOURCE_GUARDS.map(
  guard => guard.command
).join(' && ');

export const NODE_RUNTIME_CONTRACT_COMMAND =
  'pnpm --filter @jovie/web exec vitest run --config=vitest.config.ci-contracts.mts tests/unit/ci/node-runtime-policy.test.ts tests/unit/ci/node-runtime-contract.test.ts tests/unit/ci/runner-setup-action.test.ts';
export const PEN_TOKEN_PARITY_COMMAND =
  'pnpm exec node --test scripts/invariants/pen-token-parity.test.mjs scripts/pen-review/*.test.mjs && pnpm exec node scripts/invariants/pen-token-parity.mjs';
export const NODE_RUNTIME_CONTRACT_PATHS = Object.freeze([
  'apps/web/vitest.config.ci-contracts.mts',
  'apps/web/vitest.config.fast.mts',
  '.nvmrc',
  '.node-version',
  'config/node-runtime-policy.json',
  'scripts/node-runtime-policy.mjs',
  'scripts/ci-fast-lanes.mjs',
  'pnpm-lock.yaml',
  'package.json',
  'apps/console/package.json',
  'apps/ovie/package.json',
  'apps/web/package.json',
  'apps/docs/package.json',
  'apps/should-i-make/package.json',
  'apps/eve-pilot/package.json',
  'packages/jovie-cli/package.json',
  'packages/ui/package.json',
  'patches/**',
  '.github/actions/setup-node-pnpm/**',
  '.github/actions/setup-playwright/**',
  '.github/runner-image/**',
  '.github/workflows/ci.yml',
  '.github/workflows/e2e-full-matrix.yml',
  '.github/workflows/fleet-gate-refresh.yml',
  '.github/workflows/node-runtime-compatibility.yml',
  '.github/workflows/node-runtime-freshness.yml',
  '.github/workflows/pr-conflict-handler.yml',
  '.github/workflows/rolling-ci-dispatch.yml',
  'apps/web/tests/unit/ci/node-runtime-policy.test.ts',
  'apps/web/tests/unit/ci/node-runtime-contract.test.ts',
  'apps/web/tests/unit/ci/runner-setup-action.test.ts',
  'apps/web/tests/unit/ci/runner-setup-fixture.ts',
  'apps/web/tests/unit/ci/runner-setup-prepared-workspace.ts',
  'scripts/lib/__tests__/ci-fast-workflow-contract.test.mjs',
  'scripts/lib/__tests__/ci-fast-workflow-contract-argv.test.mjs',
]);
export const BILLING_COVERAGE_COMMAND = Object.freeze(
  `${BILLING_PROVENANCE_COVERAGE_COMMAND} && ${FAN_SEND_SAFETY_COVERAGE_COMMAND}`
);
export const DESKTOP_INSTALLED_IDENTITY_COVERAGE_COMMAND =
  'node --test --experimental-test-coverage --test-coverage-include=scripts/desktop-installed-apps-audit.mjs --test-coverage-lines=70 --test-coverage-branches=80 --test-coverage-functions=65 scripts/desktop-installed-apps-audit.test.mjs';

export const DESKTOP_RELEASE_COVERAGE_COMMAND =
  'node --test --experimental-test-coverage --test-coverage-include=scripts/desktop-release-assets.mjs --test-coverage-lines=75 --test-coverage-branches=88 --test-coverage-functions=65 scripts/desktop-release-guard.test.mjs scripts/desktop-release-publisher.test.mjs scripts/desktop-release-assets.test.mjs && node --test --experimental-test-coverage --test-coverage-include=apps/desktop/scripts/notarize-release-dmg.cjs --test-coverage-lines=75 --test-coverage-branches=100 --test-coverage-functions=50 scripts/desktop-release-guard.test.mjs';
// apps/web/tests/unit/ci reads .github/**, scripts/**, and other non-web
// contract inputs. Those paths select only the operations lane, which skips
// the web Unit Tests shards, so run the whole directory here (#18222 landed a
// workflow-only diff that turned main red because only Unit Tests ran it).
// Excluded here because another job or command owns them, so nothing runs
// twice: the browser-heavy Playwright artifact receipt (web Unit Tests), the
// production-marker-state coverage gate (operations structural command), and
// every unit test in the quarantine ledger (Unit Tests reruns those with
// retries under continue-on-error).
const PLAYWRIGHT_RECEIPT_CI_TEST =
  'tests/unit/ci/playwright-artifact-secrets.test.ts';
const WEB_CI_CONTRACT_ALWAYS_EXCLUDED = Object.freeze([
  PLAYWRIGHT_RECEIPT_CI_TEST,
  'tests/unit/ci/production-marker-state.test.ts',
]);
// Run by name in the web structural parts so it executes even while it sits in
// the quarantine ledger.
const DEPLOY_WORKFLOW_CI_TEST = 'tests/unit/ci/deploy-workflow.test.ts';
// Web Unit Tests run the Playwright receipt only for web merge groups/pushes
// (never PRs), so #18718 broke it unseen. Run it here when they will not.
const PLAYWRIGHT_RECEIPT_INPUTS =
  /^(\.github\/|scripts\/lib\/playwright-png\.mjs$|apps\/web\/(playwright[^/]*\.config[^/]*\.ts|tests\/unit\/ci\/playwright-artifact-secrets\.test\.ts)$)/u;
export function selectPlaywrightReceipt(event, selected, changed) {
  return event === 'pull_request'
    ? !changed?.length || changed.some(f => PLAYWRIGHT_RECEIPT_INPUTS.test(f))
    : event !== 'workflow_dispatch' && !selected.has('web');
}
export function webCiContractTestsCommand(
  ledgerPath = resolve(process.cwd(), 'apps/web/tests/quarantine.json'),
  runElsewhere = []
) {
  // An unreadable ledger fails closed onto running every contract test, but
  // files another command in the same plan names explicitly (`runElsewhere`)
  // stay excluded so they never execute twice.
  let quarantined = [];
  try {
    const ledger = JSON.parse(readFileSync(ledgerPath, 'utf8'));
    quarantined = (Array.isArray(ledger?.entries) ? ledger.entries : [])
      .filter(
        entry =>
          entry?.kind === 'unit' &&
          typeof entry.path === 'string' &&
          entry.path.startsWith('tests/unit/ci/')
      )
      .map(entry => entry.path);
  } catch (error) {
    process.stderr.write(
      `::warning::Quarantine ledger ${ledgerPath} is unreadable (${error?.message ?? error}); running every tests/unit/ci contract.\n`
    );
    quarantined = [];
  }
  const excludes = [
    ...new Set([
      ...WEB_CI_CONTRACT_ALWAYS_EXCLUDED,
      ...quarantined,
      ...runElsewhere,
    ]),
  ]
    .sort()
    .map(path => ` --exclude=${path}`)
    .join('');
  return `pnpm --filter @jovie/web exec vitest run --config=vitest.config.ci-contracts.mts tests/unit/ci${excludes}`;
}
const STRUCTURAL_RUNNER_TEST_FILES = Object.freeze([
  'scripts/lib/__tests__/ci-fast-lanes.test.mjs',
  'scripts/lib/__tests__/ci-fast-source-guard-inventory.test.mjs',
  'scripts/lib/__tests__/ci-fast-public-openapi-guard.test.mjs',
  'scripts/lib/__tests__/ci-source-guard-pool.test.mjs',
  'scripts/lib/__tests__/ci-source-guard-pool.path-gates.test.mjs',
  'scripts/lib/__tests__/ci-fast-workflow-contract.test.mjs',
  'scripts/lib/__tests__/ci-fast-workflow-contract-argv.test.mjs',
  'scripts/lib/__tests__/ci-fast-merge-queue-compatibility.test.mjs',
  'scripts/lib/__tests__/ci-fast-shard-fanin-contract.test.mjs',
]);
const STRUCTURAL_RUNNER_COVERAGE_COMMAND = `pnpm exec vitest --root scripts --config vitest.config.mts run ${STRUCTURAL_RUNNER_TEST_FILES.map(file => file.replace(/^scripts\//u, '')).join(' ')} --coverage --coverage.include=ci-fast-lanes.mjs --coverage.include=invariants/scanned-paths.mjs --coverage.include=lib/ci-repo-lanes.mjs --coverage.include=lib/ci-failure-excerpts.mjs --coverage.reporter=text --coverage.reporter=json --coverage.reportsDirectory="\${RUNNER_TEMP:-/tmp}/jovie-ci-fast-structural-coverage" --coverage.thresholds.statements=30 --coverage.thresholds.lines=32 --coverage.thresholds.branches=24 --coverage.thresholds.functions=27`;
export const STRUCTURAL_CI_CONTRACTS = Object.freeze({
  vitest: STRUCTURAL_RUNNER_TEST_FILES,
  node: [
    'scripts/ci-release-trigger-contract.test.mjs',
    '.github/scripts/analyze-test-flakiness.test.js',
    '.github/scripts/flakiness-retry-evidence.test.js',
  ],
});

/**
 * Script contracts that no other CI command ran (orphan sweep). The
 * scripts/lib/ci-script-test-inventory guard fails when a scripts/ test file
 * is not run by any CI entry point. Use *.contract.test.mjs or opt a family
 * into discovery with a sibling script-contracts.json array of name prefixes.
 */
/**
 * Hosted structural Python regressions share one dependency policy: CI must
 * have pytest + coverage.py (installed from .github/requirements/pytest.txt);
 * a local checkout without them skips with a notice.
 * @param {string} body
 */
const structuralPythonRegression = body =>
  `if python3 -c "import coverage, pytest, xdist" 2>/dev/null; then ${body}; elif [ "\${CI:-}" = "true" ]; then echo "::error::pytest/coverage/xdist missing from hosted structural lane" >&2; exit 1; else echo "pytest/coverage/xdist not installed — skip local structural regressions"; fi`;

export { STRUCTURAL_PYTEST_FILES, scriptContractNodeArgs };

/**
 * The structural pytest suite (420 tests, 132s of one hosted run) was the
 * lane's longest single command, so the bounded pool could not shorten it.
 * Two shards over the identical file list select `-k EXPR` and
 * `-k "not (EXPR)"`: every collected test matches exactly one of them, so the
 * pair runs precisely the original suite. EXPR names the heaviest
 * test_gh_retry.py classes (~half the measured suite time); a rename that
 * empties the first shard fails it (pytest exit 5) instead of dropping tests.
 * Each shard owns its basetemp and skips the shared repo-root .pytest_cache.
 */
export const STRUCTURAL_PYTEST_SHARD_EXPRESSION =
  'TestDrainPrQueueWiring or TestNativeAdmissionReceiptReconciliation';

/** @param {string} shard @param {string} expression */
// The suite spawns thousands of short-lived jq/gh/node processes, so it is CPU-bound on
// process startup: pytest-xdist spreads each shard over two workers. Two, not auto: both shards
// run concurrently on the 4 vCPU structural python job; more measured slower (JovieInc/Jovie#18657).
const structuralPytestShard = (shard, expression) =>
  `python3 -m pytest -n 2 --durations=20 -v -p no:cacheprovider --basetemp="\${RUNNER_TEMP:-/tmp}/jovie-structural-pytest-${shard}" -k "${expression}" ${STRUCTURAL_PYTEST_FILES.join(' ')}`;

export const STRUCTURAL_PYTEST_SHARD_COMMANDS = Object.freeze([
  structuralPytestShard('a', STRUCTURAL_PYTEST_SHARD_EXPRESSION),
  structuralPytestShard('b', `not (${STRUCTURAL_PYTEST_SHARD_EXPRESSION})`),
]);
const STRUCTURAL_PYTEST_PARTS = STRUCTURAL_PYTEST_SHARD_COMMANDS.map(
  structuralPythonRegression
);
/**
 * Commands ci-fast (structural python) runs instead of remaining: the pytest
 * shards plus the two longest node-only suites (55s + 46s wall of remaining's
 * CPU-bound pool, which the python job finished ~145s ahead of).
 */
const STRUCTURAL_PYTHON_JOB_PARTS = new Set([
  ...STRUCTURAL_PYTEST_PARTS,
  'pnpm invariants:check',
  'pnpm ci:control:test',
]);

/**
 * Prefixes of the @jovie/web Vitest runs that ci-fast (structural web) takes
 * from remaining's pool alongside the web product lane (runStructural).
 */
export const STRUCTURAL_WEB_JOB_PREFIXES = Object.freeze([
  'pnpm --filter @jovie/web exec ',
  'pnpm --dir apps/web exec ',
]);

const LANES_COVERAGE_RUN = lanesCoverageRun(LANES_PYTEST_SHARDS, 'jovie-lanes');
export const LANES_COVERAGE_GROUP_COMMANDS = lanesCoverageGroupCommands(
  LANES_PYTEST_SHARDS,
  lanesCoverageRun,
  structuralPythonRegression
);

/** @jovie/api-client (TS) unit + conformance suite, run with the operations lane. */
export const API_CLIENT_TS_COMMAND =
  'pnpm --filter @jovie/api-client exec vitest run --coverage --coverage.include=gh.ts --coverage.thresholds.lines=85 --coverage.thresholds.branches=80 --coverage.reportsDirectory="${RUNNER_TEMP:-/tmp}/jovie-api-client-ts-coverage" --maxWorkers=2';
/** @jovie/research router + decision log suite, run with the operations lane. */
export const RESEARCH_TS_COMMAND = 'pnpm --filter @jovie/research test';

/** scripts/apiclient: the Python port, held to the same conformance fixtures. */
export const API_CLIENT_PY_COMMAND = structuralPythonRegression(
  'COVERAGE_FILE="${RUNNER_TEMP:-/tmp}/jovie-apiclient.coverage" python3 -m coverage run --branch --include="*/scripts/apiclient/*" -m pytest scripts/tests/test_apiclient.py scripts/tests/test_apiclient_adapters.py scripts/tests/test_apiclient_conformance.py scripts/tests/test_apiclient_pricing.py -q -p no:cacheprovider --basetemp="${RUNNER_TEMP:-/tmp}/jovie-apiclient-pytest" && COVERAGE_FILE="${RUNNER_TEMP:-/tmp}/jovie-apiclient.coverage" python3 -m coverage report --fail-under=85'
);

const LANES_COVERAGE_REPORT_COMMANDS = LANES_COVERAGE_FLOORS.map(
  ({ include, floor }) =>
    'COVERAGE_FILE="${RUNNER_TEMP:-/tmp}/jovie-lanes.coverage" python3 -m coverage report --include="' +
    include +
    '" --fail-under=' +
    floor
);
// Run the CPU-heavy coverage shards alone; keep every main-branch floor.
export const LANES_COVERAGE_COMMAND = structuralPythonRegression(
  [LANES_COVERAGE_RUN, ...LANES_COVERAGE_REPORT_COMMANDS].join(' && ')
);
export const STRUCTURAL_PYTHON_REGRESSION_COMMANDS = Object.freeze([
  LANES_COVERAGE_COMMAND,
  ...STRUCTURAL_PYTEST_PARTS,
]);
export const DERIVED_SCRIPT_CONTRACTS = discoverScriptContracts(
  existsSync(resolve(process.cwd(), 'scripts'))
    ? process.cwd()
    : resolve(import.meta.dirname, '..')
);
export const SCRIPT_CONTRACT_NODE_TESTS = Object.freeze([
  ...DERIVED_SCRIPT_CONTRACTS.node,
  'scripts/agent-identity-parity.test.mjs',
  'scripts/skill-evals/receipt.test.mjs scripts/skill-evals/live-outcome.test.mjs scripts/skill-evals/release.test.mjs scripts/skill-evals/ab-blind.test.mjs',
  'scripts/actions-runway/report.test.mjs',
  'scripts/skill-packs/catalog.test.mjs scripts/skill-packs/contract.test.mjs scripts/skill-packs/pins.test.mjs scripts/skill-packs/removal.test.mjs scripts/skill-packs/risk.test.mjs',
  'scripts/lib/__tests__/vitest-source-shard.test.mjs scripts/lib/__tests__/vitest-source-shard-integration.test.mjs',
  // RSI ASR-042..046 fixtures run once via the anti-slop lane command above; do not also list the file here or the suite double-runs per PR.
  'scripts/lib/__tests__/source-docs-scope.test.mjs',
  'scripts/lib/__tests__/source-generation-preserve.test.mjs', // TIM-210 same-shard generation preserve.
  'scripts/lib/__tests__/pr-visual-people-capture.test.mjs scripts/invariants/marketing-critic/viewport-frame.test.mjs',
  'scripts/lib/__tests__/pr-visual-privacy-routing.test.mjs', // JOVI-189 privacy paths stay non-rendering.
  'scripts/schedule-trigger-guard.test.mjs scripts/workflow-run-cascade-guard.test.mjs scripts/watcher-cost-guard.test.mjs', // JOV-12720/JOV-17168 event guards + watcher cost cards.
  'scripts/resolve-main-sha.test.mjs', // JOV-12497 SIGPIPE regression.
  '.github/scripts/lighthouse-build-baseline.test.mjs .github/scripts/rollback-rotation-veto.test.mjs',
  '.github/scripts/matrix-outcomes.test.mjs',
  '.github/scripts/staging-public-unfurls.test.mjs',
  'scripts/dogfood-truth-intake.test.mjs', // JOV-7140 dogfood loop intake.
  'scripts/chat-outcome-intake.test.mjs', // Daily chat outcome judge intake.
  'scripts/canon-merged-sources.test.mjs',
  'scripts/desktop-stamp-evidence.test.mjs scripts/desktop-stamp-ownership.test.mjs',
  'scripts/summer/pr-no-stall.test.mjs scripts/summer/pr-no-stall-list.test.mjs scripts/summer/pr-no-stall-apply.test.mjs',
  'scripts/hostops/pen-golden-path-sync.test.mjs',
  'scripts/design/pen-inspect.test.mjs scripts/design/pen-refs.test.mjs',
  'scripts/design/pen-eval-ledger.test.mjs scripts/pen-review/pins.test.mjs',
  'scripts/design/pen-draft-publish.test.mjs scripts/design/ref-boards.test.mjs',
  'scripts/admin-page-shots-publish.test.mjs',
  'scripts/design/pen-draft-picture.test.mjs scripts/design/pen-draft-lint.test.mjs',
  'scripts/design/pen-draft-frames.test.mjs',
  'scripts/design/pen-data-backed-ship.test.mjs',
  'scripts/design/bind-golden-path-nodes.test.mjs',
  'scripts/design-write-swarm/design-write-swarm.test.mjs',
  'scripts/hostops/pen-files-worker/src/index.test.mjs',
  'scripts/runner-pool-routing.test.mjs scripts/lib/__tests__/unit-runner-warm-canary-gate.test.mjs',
  'scripts/sentry-build-config.test.mjs',
  'scripts/next-telemetry.test.mjs',
  'scripts/lib/__tests__/orphan-screenshot-guard.test.mjs',
  'scripts/lib/__tests__/pr-visual-routing-boundaries.test.mjs scripts/lib/__tests__/pr-visual-mac-approvals.test.mjs scripts/lib/__tests__/pr-visual-claim-boundaries.test.mjs scripts/lib/__tests__/pr-visual-merch-routing.test.mjs scripts/lib/__tests__/pr-visual-checkout-funnel-routing.test.mjs scripts/lib/__tests__/pr-visual-routing-pages.test.mjs scripts/lib/__tests__/pr-visual-routing-native.test.mjs scripts/lib/__tests__/pr-visual-routing-resolver.test.mjs scripts/lib/__tests__/pr-visual-agent-distribution-routing.test.mjs scripts/lib/__tests__/pr-visual-capture-task-states.test.mjs scripts/lib/__tests__/pr-visual-capture-shell.test.mjs scripts/lib/__tests__/pr-visual-capture-signin.test.mjs scripts/lib/__tests__/pr-visual-blog-capture-surfaces.test.mjs scripts/lib/__tests__/pr-visual-music-resolver-routing.test.mjs scripts/lib/__tests__/pr-visual-routing-discography.test.mjs',
  'scripts/lib/__tests__/pr-visual-capture-onboarding.test.mjs scripts/lib/__tests__/pr-visual-ios-auth.test.mjs scripts/lib/__tests__/pr-visual-voice-navigation-routing.test.mjs scripts/lib/__tests__/pr-visual-capture-account.test.mjs',
  'scripts/lib/__tests__/spend-guard.test.mjs scripts/lib/__tests__/spend-guard-anomalies.test.mjs',
  'scripts/lib/__tests__/wins-ledger.test.mjs scripts/lib/__tests__/usage-ledger.test.mjs',
  'scripts/lib/__tests__/wins-measure.test.mjs',
  'scripts/lib/__tests__/wins-store.test.mjs scripts/lib/__tests__/wins-merge-event.test.mjs scripts/lib/__tests__/wins-summer-loop.test.mjs',
  'scripts/pr-open.test.mjs scripts/pr-open-evidence.test.mjs scripts/pr-open-priority.test.mjs',
  'scripts/pr-open-win.test.mjs scripts/pr-body-lint.test.mjs scripts/agent-pr-review-gate.test.mjs',
  'scripts/done-check.test.mjs',
  'scripts/lib/__tests__/sources-of-truth.test.mjs',
  'scripts/invariants/duplicate-literals.test.mjs',
  'scripts/invariants/jump-policy-pin.test.mjs',
  'scripts/lib/__tests__/source-drift.test.mjs',
  'scripts/lib/__tests__/typecheck-slot.test.mjs scripts/typecheck-web-tests.test.mjs scripts/lib/web-test-typecheck-shards.test.mjs',
  'scripts/typecheck-native-qualification.test.mjs',
  'scripts/lib/native-typecheck-evidence.test.mjs',
  'scripts/lib/native-typecheck-graph.test.mjs',
  'scripts/lib/native-typecheck-redirect.test.mjs',
  'scripts/lib/native-typecheck-redirect-worker.test.mjs',
  'scripts/preflight.test.mjs',
  'scripts/preflight-step-control.test.mjs',
  'scripts/preflight-offline-prepare.test.mjs',
  'scripts/installation-budget-sentinel.test.mjs',
  'scripts/layout-guard-pen-contracts.test.mjs',
  'scripts/invariants/shell-ia.test.mjs scripts/invariants/shared-ci-pin.test.mjs', // JOV-INV-047, JOV-INV-050
  'scripts/lib/ci-vitest-heap.test.mjs',
  'scripts/ci-rounds-report.test.mjs scripts/ci-minutes-budget.test.mjs',
  'scripts/preflight-changed.test.mjs',
  'scripts/preflight-process-timeout.test.mjs',
  'scripts/lib/preflight-failure-summary.test.mjs',
  'scripts/preflight-source-size.test.mjs',
  'scripts/preflight-changed-format.test.mjs',
  'scripts/preflight-remote.test.mjs scripts/lib/__tests__/preflight-actions.test.mjs scripts/lib/__tests__/preflight-actions-recursion.test.mjs',
  'scripts/lib/__tests__/prepush-offload.test.mjs',
  'scripts/preflight-install.test.mjs',
  'scripts/lib/__tests__/ci-rounds.test.mjs',
  'scripts/lib/__tests__/linear-reference-requirement.test.mjs', // JOV-13063 observe-mode Linear reference check.
  'scripts/invariants/copy-leak/copy-leak.test.mjs',
  'scripts/invariants/offer-claims/offer-claims.test.mjs',
  'scripts/copy-inventory/extract.test.mjs',
  'scripts/invariants/stat-claims/stat-claims.test.mjs',
  'scripts/lib/__tests__/proof-loop.test.mjs',
  'scripts/public-benchmark/proof-observations.test.mjs',
  ...TEST_PLANNER_CONTRACT_TESTS,
  '.claude/hooks/post-task-validate.test.mjs',
  '.claude/hooks/prod-db-session-guard.test.mjs .claude/hooks/session-budget.test.mjs .claude/hooks/pretool-guards.test.mjs ops/agent-policy/portable-hooks.test.mjs ops/agent-policy/portable-hooks-failures.test.mjs scripts/agent/codex-context-event.test.mjs',
  'scripts/agent-context/agents-split-gate.test.mjs scripts/agent-context/check.test.mjs scripts/agent-context/retired-mcp-guard.test.mjs scripts/agent-context/connector-first-check.test.mjs scripts/agent-context/connector-first-main-intake.test.mjs scripts/agent-context/first-attempt-invariants.test.mjs',
  'scripts/agent-context/memory.test.mjs scripts/agent/fix-claim.test.mjs',
  'scripts/agent/pen-native-semantic-manifest-contract.test.mjs',
  'scripts/agent/pen-registry-audit.test.mjs scripts/agent/pen-workspace-profiles.test.mjs scripts/agent/pen-workspace-authority-alignment.test.mjs',
  'scripts/api-route-pruning.test.mjs',
  'scripts/artist-profile-conformance.test.mjs',
  'scripts/backlog-orchestrator/__tests__/admission-disposition.test.mjs',
  'scripts/backlog-orchestrator/__tests__/admission-receipt.test.mjs',
  'scripts/backlog-orchestrator/__tests__/backlog-census-retry.test.mjs',
  'scripts/backlog-orchestrator/__tests__/mutation-sweep-rate-limit-stop.test.mjs',
  'scripts/backlog-orchestrator/__tests__/backlog-hygiene.test.mjs',
  'scripts/backlog-orchestrator/__tests__/backlog-remediation.test.mjs scripts/backlog-orchestrator/__tests__/usage-ledger-consumer.test.mjs',
  'scripts/backlog-orchestrator/__tests__/conversation-intake.test.mjs',
  'scripts/backlog-orchestrator/__tests__/deterministic-gates.test.mjs',
  'scripts/backlog-orchestrator/__tests__/gbrain-metrics.test.mjs scripts/backlog-orchestrator/__tests__/governor-recovery-stalls.test.mjs',
  'scripts/backlog-orchestrator/__tests__/intake-readiness.test.mjs',
  'scripts/backlog-orchestrator/__tests__/lane-capacity.test.mjs',
  'scripts/backlog-orchestrator/__tests__/plan-gate.test.mjs',
  'scripts/backlog-orchestrator/__tests__/runtime-state.test.mjs',
  'scripts/backlog-orchestrator/__tests__/shipping-observability.test.mjs',
  'scripts/backlog-orchestrator/__tests__/strategy-index.test.mjs',
  'scripts/backlog-orchestrator/__tests__/summer-live-state.test.mjs',
  'scripts/ci-cache-policy.test.mjs',
  'scripts/db/captain-baselines.test.mjs scripts/db/lint-changed-migrations.test.mjs',
  'scripts/ci-release-incident-contract.test.mjs',
  'scripts/company-assets/company-assets.test.mjs',
  'scripts/deprecation-clearance.test.mjs',
  'scripts/security-advisory-intake.test.mjs scripts/security-advisory-intake.renewal.test.mjs',
  'scripts/security-advisory-intake.close-scan.test.mjs scripts/security-advisory-canceled.test.mjs',
  'scripts/sonar-token-validation.test.mjs',
  'scripts/design-authority-guard.test.mjs',
  'scripts/evals/artist-identity.test.mjs',
  'scripts/evals/gtm-lead-copy.test.mjs scripts/evals/photo-swipe.test.mjs',
  'scripts/evals/release-task-cluster.test.mjs',
  'scripts/evals/summer-ops-card-copy.test.mjs scripts/smart-link-eval/run.test.mjs scripts/smart-link-eval/build-corpus.test.mjs',
  'scripts/buyer-eval/buyer-eval.test.mjs',
  'scripts/output-quality/intent-eval.test.mjs scripts/output-quality/output-check.test.mjs',
  'scripts/buyer-eval/gate.test.mjs scripts/buyer-eval/homepage-pair.test.mjs',
  'scripts/investor-deck/investor-deck.test.mjs scripts/investor-deck/eval.test.mjs scripts/investor-deck/gate.test.mjs',
  'scripts/queue-dequeue.test.mjs',
  'scripts/fleet-audit/import-github-audit.test.mjs',
  'scripts/golden-path-walk/latency-gate.test.mjs scripts/golden-path-walk/launch-prerequisite.test.mjs',
  'scripts/golden-path-walk/shared-auth.test.mjs',
  'scripts/prod-review/engine.test.mjs scripts/prod-review/render.test.mjs scripts/prod-review/checks.test.mjs scripts/prod-review/intake.test.mjs',
  'scripts/positioning/positioning.test.mjs scripts/truth/truth.test.mjs scripts/competitor-registry/projection.test.mjs scripts/business-model/grade.test.mjs',
  'scripts/positioning/positioning.test.mjs scripts/truth/truth.test.mjs',
  'scripts/gate-ladder/gate-ladder.test.mjs',
  'scripts/homepage-screenshot-output.test.mjs',
  'scripts/phantom-merges.test.mjs',
  'scripts/invariants/art-direction/hue.test.mjs',
  'scripts/hooks/verify-git-hooks.test.mjs',
  'scripts/hooks/pre-push-gate.test.mjs',
  'scripts/hooks/pr-size-local.test.mjs',
  'scripts/hooks/company-size.test.mjs',
  'scripts/hooks/warden-ci-review.test.mjs scripts/hooks/warden-local-review.test.mjs scripts/hooks/warden-local-review-default.test.mjs',
  'scripts/hooks/warden-observation.test.mjs',
  'scripts/hooks/warden-triage.test.mjs',
  'scripts/node-runtime-bump.test.mjs',
  'scripts/invariants/art-direction/hero-scroll.test.mjs',
  'scripts/invariants/art-direction/press-state.test.mjs',
  'scripts/idea-radar/idea-radar.test.mjs scripts/idea-radar/upstream-source-observation.test.mjs',
  'scripts/apple-change-ingest/apple-change-ingest.test.mjs',
  'scripts/invariants/art-direction/images.test.mjs',
  'scripts/invariants/art-direction/imagery-provenance.test.mjs',
  'scripts/invariants/art-direction/accent-pack-gradient-fill.test.mjs',
  'scripts/invariants/art-direction/no-invented-customer.test.mjs',
  'scripts/invariants/assurance-matrix.test.mjs',
  'scripts/invariants/browser-owned-input.test.mjs',
  'scripts/invariants/onboarding-screen-registration.test.mjs',
  'scripts/invariants/founder-calibration.test.mjs',
  'scripts/invariants/gate-weakening-detector.test.mjs',
  'scripts/invariants/jev-revision-report.test.mjs',
  'scripts/invariants/jev-writing-readiness.test.mjs',
  'scripts/time-bomb/scan.test.mjs',
  'scripts/invariants/model-audit-contract.test.mjs',
  'scripts/invariants/pr-lifecycle-contract.test.mjs',
  'scripts/invariants/quality-saturation.test.mjs',
  'scripts/invariants/screen-audit-filing.test.mjs',
  'scripts/invariants/screen-audit.test.mjs',
  'scripts/invariants/oasdiff-breaking-change.test.mjs',
  'scripts/invariants/oasdiff-merged-tree-baseline.test.mjs',
  'scripts/invariants/ui-escape-holdout.test.mjs',
  'scripts/invariants/virtual-models.test.mjs',
  'scripts/invariants/writing-surfaces.test.mjs',
  '.github/scripts/testflight-release-lease.test.mjs',
  '.github/scripts/mutation-next-target.test.mjs',
  '.github/scripts/mutation-next-target-cli.test.mjs',
  '.github/scripts/mutation-next-target-workflow.test.mjs',
  'scripts/inbound-loop/inbound-loop.test.mjs',
  'scripts/lanes/ops-report.test.mjs',
  'scripts/merge-queue-green-enroll.test.mjs scripts/merge-queue-green-enroll-security.test.mjs',
  'scripts/preflight-runner-parity.test.mjs', // TIM-248 unit 5 sandbox A self-test.
  'scripts/merge-queue-guard-hold.test.mjs',
  'scripts/lib/__tests__/merge-group-victim-rearm.test.mjs',
  'scripts/lib/__tests__/pr-unacquired-runner-rerun.test.mjs scripts/lib/__tests__/main-release-runner-rerun.test.mjs',
  'scripts/automation-liveness-gate.test.mjs',
  'scripts/liveness-run-list-cache.test.mjs',
  'scripts/dequeue-held-reason.test.mjs',
  'scripts/release-lag-check.test.mjs',
  'scripts/production-controller-read-token.test.mjs',
  'scripts/lib/__tests__/lane-fix-relay-wakes.test.mjs',
  'scripts/lib/__tests__/gh-call-tally.test.mjs',
  'scripts/lib/__tests__/quota-deferred-heads.test.mjs',
  'scripts/hold-contract.test.mjs',
  'scripts/invariants/art-direction/surface-media.test.mjs',
  'scripts/invariants/marketing-critic/marketing-critic.test.mjs',
  'scripts/lib/__tests__/admission-hold-labels.test.mjs',
  'scripts/lib/__tests__/source-validation-dedup-workflow.test.mjs',
  'scripts/lib/__tests__/source-validation-coverage.test.mjs scripts/lib/__tests__/source-coverage-cap.test.mjs',
  'scripts/lib/__tests__/source-validation-migration.test.mjs scripts/lib/__tests__/source-validation-residual-lanes.test.mjs',
  'scripts/ci/golden-path-gates.test.mts',
  'scripts/ci/mq-parity-scope.test.mjs',
  'scripts/linear-team-drift.test.mjs',
  'scripts/lib/__tests__/source-validation-brand-safety.test.mjs scripts/lib/__tests__/source-validation-lane-classification.test.mjs',
  'scripts/lib/__tests__/security-evidence-history-checkout.test.mjs',
  '.github/scripts/security-source-history.test.mjs',
  '.github/scripts/source-base.test.mjs',
  'scripts/retire-coverage-reports.test.mjs',
  'scripts/publish-coverage-report.test.mjs',
  'scripts/coverage-artifact-baseline.test.mjs',
  'scripts/lib/__tests__/canonical-artist-site-intake.test.mjs',
  'scripts/lib/__tests__/canonical-json.test.mjs',
  'scripts/lib/__tests__/format-biome-json.test.mjs',
  'scripts/lib/__tests__/flake-ledger-workflow.test.mjs scripts/lib/__tests__/stripe-staging-webhook.test.mjs',
  'scripts/lib/__tests__/linear-cooldown.test.mjs scripts/lib/__tests__/linear-usage.test.mjs',
  'scripts/lib/__tests__/policy-gate-liveness.test.mjs',
  'scripts/lib/observability-fingerprint.test.mjs',
  'scripts/logo-asset-normalization.test.mjs',
  'scripts/ops/firecrawl-crawl.test.mjs',
  'scripts/ovie-factory/captain-watchdog.test.mts scripts/ovie-factory/dispatch.test.mts scripts/ovie-factory/circuit-breaker.test.mts scripts/ovie-factory/goal-loop.test.mts scripts/ovie-factory/captain-watchdog-run.test.mts',
  'scripts/performance-artifact-retention.test.mjs',
  'scripts/prebuild-install-dep0176.test.mjs',
  'scripts/public-benchmark/public-benchmark.test.mjs',
  'scripts/catalog-completeness/check.test.mjs',
  'scripts/quality-gap-finder.test.mjs',
  'scripts/screenshot-loop/screenshot-bug-loop.test.mjs',
  'scripts/security/audit-workflow-execution.test.mjs',
  'scripts/security/findings.test.mjs scripts/security/legacy-pii-format-counts.test.mjs',
  'scripts/security/sarif-upload-gate.test.mjs',
  'scripts/summer-commissioning/canonical-registry.test.mjs',
  'scripts/summer-commissioning/commissioning.test.mjs',
  'scripts/summer-commissioning/company-registry.test.mjs',
  'scripts/summer-commissioning/contracts.test.mjs',
  'scripts/summer-commissioning/impact-forecast.test.mjs',
  'scripts/summer-commissioning/product-quality-governor.test.mjs',
  'scripts/summer-commissioning/project-creation-policy.test.mjs',
  'scripts/summer-commissioning/receipt-trust.test.mjs',
  'scripts/vercel-source-contract.test.mjs',
  'scripts/verify-workflow-references.test.mjs',
  'scripts/vision/art-evaluator.test.mjs scripts/vision/media-score.test.mjs scripts/eyes/check.test.mjs',
  'scripts/screenshot-publish-cadence.test.mjs',
  'scripts/visual-baseline-adopt.test.mjs',
  'scripts/gbrain-compounding/gbrain-compounding.test.mjs',
  'scripts/voc/voc-mine.test.mjs',
  'scripts/web-ai-health-intake.test.mjs',
  'scripts/weekly-agent-readiness.test.mjs',
  'scripts/lib/__tests__/pr-fleet-rules-workflow.test.mjs',
  'scripts/lib/__tests__/wake-fanout-contract.test.mjs scripts/lib/__tests__/merge-queue-runner-yield.test.mjs scripts/lib/__tests__/merge-queue-stall-guard.test.mjs',
  'scripts/design-system-source-ratchet.test.mjs',
  'scripts/review-escapes.test.mjs',
  'scripts/test-quality/test-duration-ratchet.test.mjs',
  'scripts/catalog-duplicate-report.test.mjs scripts/backlog-orchestrator/__tests__/leverage-first-ordering.test.mjs',
  'scripts/lib/__tests__/pr-visual-capture-workspace.test.mjs scripts/lib/__tests__/verify-staging-alias-for-cert.test.mjs',
]);
export const DEPRECATION_COVERAGE_COMMAND =
  'node --test --experimental-test-coverage --test-coverage-include=scripts/deprecation-clearance.mjs --test-coverage-include=scripts/lib/deprecation-observation.mjs --test-coverage-lines=90 --test-coverage-branches=80 --test-coverage-functions=90 scripts/deprecation-clearance.test.mjs';
// Discoverable for affected PR guards; structural CI runs it once with coverage and a fixed floor.
export const ASSURANCE_MATRIX_COVERAGE_COMMAND =
  'node --test --experimental-test-coverage --test-coverage-include=scripts/invariants/assurance-matrix.mjs --test-coverage-lines=90 --test-coverage-branches=55 --test-coverage-functions=100 scripts/invariants/assurance-matrix.test.mjs';
export const PR_OPEN_COVERAGE_COMMAND =
  'node --test --experimental-test-coverage --test-coverage-include=scripts/pr-open.mjs --test-coverage-lines=90 --test-coverage-branches=75 --test-coverage-functions=90 scripts/pr-open.test.mjs scripts/pr-open-evidence.test.mjs scripts/pr-open-win.test.mjs scripts/pr-open-priority.test.mjs scripts/pr-body-lint.test.mjs scripts/agent-pr-review-gate.test.mjs';

export const SCRIPT_CONTRACT_NODE_COMMAND = `${PR_OPEN_COVERAGE_COMMAND} && ${DEPRECATION_COVERAGE_COMMAND} && ${CODEX_BOOTSTRAP_COVERAGE_COMMAND} && ${ASSURANCE_MATRIX_COVERAGE_COMMAND} && node --import tsx --test --test-isolation=none scripts/content-os/project.test.mts scripts/lib/__tests__/lesson-analysis.test.mjs && pnpm --filter @jovie/copy exec vitest run --config vitest.config.mts transport.test.ts judge.test.ts && ${scriptContractNodeArgs(
  SCRIPT_CONTRACT_NODE_TESTS.filter(
    test => test !== 'scripts/invariants/assurance-matrix.test.mjs'
  )
)
  .map(args => `node ${args.join(' ')}`)
  .join(' && ')}`;
export const MESH_HOST_ACK_COVERAGE_COMMAND =
  'pnpm exec vitest --root scripts --config vitest.config.mts run lib/__tests__/mesh-host-ack.test.mjs --coverage.enabled --coverage.provider=v8 --coverage.include=lanes/mesh-host-ack.mjs --coverage.reportsDirectory="${RUNNER_TEMP:-/tmp}/jovie-mesh-host-ack-coverage" --coverage.reporter=text --coverage.reporter=json --coverage.reporter=json-summary --coverage.thresholds.perFile=true --coverage.thresholds.lines=99 --coverage.thresholds.statements=99 --coverage.thresholds.branches=90 --coverage.thresholds.functions=100';
export const MESH_NATIVE_TERMINAL_COVERAGE_COMMAND =
  'pnpm exec vitest --root scripts --config vitest.config.mts run lib/__tests__/mesh-native-terminal.test.mjs --coverage.enabled --coverage.provider=v8 --coverage.include=lanes/mesh-native-terminal.mjs --coverage.reportsDirectory="${RUNNER_TEMP:-/tmp}/jovie-mesh-native-terminal-coverage" --coverage.reporter=text --coverage.reporter=json --coverage.reporter=json-summary --coverage.thresholds.perFile=true --coverage.thresholds.lines=90 --coverage.thresholds.statements=90 --coverage.thresholds.branches=85 --coverage.thresholds.functions=90';
export const MESH_RUNTIME_BUNDLE_COVERAGE_COMMAND =
  'pnpm exec vitest --root scripts --config vitest.config.mts run lib/__tests__/mesh-runtime-bundle.test.mjs --coverage.enabled --coverage.provider=v8 --coverage.include=lanes/mesh-runtime-bundle.mjs --coverage.reportsDirectory="${RUNNER_TEMP:-/tmp}/jovie-mesh-runtime-bundle-coverage" --coverage.reporter=text --coverage.reporter=json --coverage.reporter=json-summary --coverage.thresholds.perFile=true --coverage.thresholds.lines=90 --coverage.thresholds.statements=90 --coverage.thresholds.branches=85 --coverage.thresholds.functions=100';
export const MESH_CURRENT_WIRE_COVERAGE_COMMAND =
  'pnpm exec vitest --root scripts --config vitest.config.mts run lib/__tests__/mesh-current-wire.test.mjs --coverage.enabled --coverage.provider=v8 --coverage.include=lanes/mesh-current-wire.mjs --coverage.reportsDirectory="${RUNNER_TEMP:-/tmp}/jovie-mesh-current-wire-coverage" --coverage.reporter=text --coverage.reporter=json --coverage.reporter=json-summary --coverage.thresholds.perFile=true --coverage.thresholds.lines=90 --coverage.thresholds.statements=90 --coverage.thresholds.branches=85 --coverage.thresholds.functions=100';
export const VALIDATION_LIFECYCLE_COVERAGE_COMMAND =
  'pnpm exec vitest --root scripts --config vitest.config.mts run lib/__tests__/validation-lifecycle.test.mjs lib/__tests__/validation-sync.test.mjs lib/__tests__/github-pull-snapshots.test.mjs lib/__tests__/linear-sync-on-merge.test.mjs lib/__tests__/linear-sync-looks-right.contract.test.mjs lib/__tests__/linear-merge-receipt.test.mjs lib/__tests__/linear-conflict-holds.test.mjs lib/__tests__/founder-taste-order.test.mjs lib/__tests__/ordinary-issue-validation-closure-replay.test.mjs --maxWorkers=1 --coverage --coverage.include="lib/{validation-lifecycle,validation-sync,linear-sync-on-merge,linear-merge-receipt,linear-conflict-holds,founder-taste-order,outcome-residual-policy}.mjs" --coverage.reporter=text --coverage.reporter=json-summary --coverage.reportsDirectory="${RUNNER_TEMP:-/tmp}/jovie-validation-lifecycle-coverage" --coverage.thresholds.perFile --coverage.thresholds.lines=90 --coverage.thresholds.statements=90 --coverage.thresholds.branches=75 --coverage.thresholds.functions=85';
// Keep scanner-heavy script contracts outside V8 instrumentation; cover document helpers in a small separate process.
// Release-lineage contracts. Main Health's idle probe (scripts/main-health.mjs --structural) runs the same
// files: production-release-supersession held the date that expired on 2026-11-10 and failed every group for 8 h.
export const RELEASE_LINEAGE_CONTRACT_COMMAND =
  'pnpm exec vitest --root scripts --config vitest.config.mts run lib/__tests__/recheck-main-lineage-auth.test.mjs lib/__tests__/recheck-main-lineage-advancing.test.mjs lib/__tests__/production-release-supersession.test.mjs lib/__tests__/staging-controller-supersession.test.mjs lib/__tests__/staging-receipt-fetch-real-gh.test.mjs lib/__tests__/staging-generation-lineage.test.mjs lib/__tests__/release-lineage-gate.test.mjs lib/__tests__/release-lineage-yield-outputs.test.mjs lib/__tests__/release-risk-policy.test.mjs lib/__tests__/release-range-risk.test.mjs lib/__tests__/vitest-retry-reporter.test.mjs';
export const SCRIPT_CONTRACT_VITEST_TESTS = Object.freeze([
  ...DERIVED_SCRIPT_CONTRACTS.vitest,
  'scripts/lib/__tests__/preflight-parity.test.mjs', // TIM-248 unit 5 selection + reporting.
  'scripts/lib/__tests__/merge-group-failure-hold.test.mjs scripts/lib/__tests__/instruction-contract-errors.test.mjs scripts/lib/__tests__/rendering-reachability.test.mjs',
  'scripts/lib/__tests__/merge-queue-ejection-reenrollment.test.mjs scripts/lib/__tests__/doctrine-loop-emit.test.mjs',
  'scripts/lib/__tests__/changed-test-coverage-diagnostics.test.mjs scripts/lib/__tests__/product-lane-classifier-x402.test.mjs',
  'scripts/lib/__tests__/automation-liveness-lost-state-recovery.test.mjs scripts/lib/__tests__/summer-pr-age-rule.test.mjs',
  'scripts/lib/__tests__/canonical-profile-json-handoff.test.mjs scripts/lib/__tests__/canonical-host-shadow.test.mjs scripts/lib/__tests__/detect-ci-path-changes-pipefail.test.mjs',
  'scripts/lib/__tests__/merge-group-shard-failure-hold.test.mjs scripts/lib/__tests__/merge-group-dequeue-reconciliation.test.mjs',
  'scripts/lib/__tests__/merge-group-sibling-burn-contract.test.mjs scripts/lib/__tests__/merge-group-unit-setup-contract.test.mjs',
  'scripts/lib/__tests__/gh-api-hold-retry.test.mjs scripts/lib/__tests__/neon-surface.test.mjs scripts/lib/__tests__/rules-first-decisions.test.mjs',
  'scripts/lib/__tests__/prod-cert.test.mjs',
  'scripts/lib/__tests__/prod-cert-browser.test.mjs scripts/lib/__tests__/prod-cert-evidence.test.mjs scripts/lib/__tests__/prod-cert-verdict.test.mjs scripts/lib/__tests__/prod-cert-readback.test.mjs',
  'scripts/lib/__tests__/prod-cert-skew.test.mjs scripts/lib/__tests__/prod-cert-carry.test.mjs scripts/lib/__tests__/prod-cert-lenses.test.mjs',
  'scripts/lib/__tests__/prod-cone-cases.test.mjs scripts/lib/__tests__/prod-cone-scoreboard-clobber.test.mjs',
  'scripts/lib/__tests__/cert-bottleneck.test.mjs',
  'scripts/lib/__tests__/turbo-cache-stats.test.mjs',
  'scripts/lib/__tests__/summer-improvement-loop-config.test.mjs',
  'scripts/lib/__tests__/merge-group-ahead-attribution.test.mjs',
  'scripts/lib/__tests__/merge-group-shard-attribution.test.mjs',
  'scripts/lib/__tests__/vendored-actions.test.mjs',
  'scripts/lib/__tests__/api-quota-report.test.mjs scripts/lib/__tests__/api-quota-sampling.test.mjs',
  'scripts/lib/__tests__/nightly-agent-workflow.test.mjs',
  'scripts/lib/__tests__/stryker-babel-compatibility.test.mjs',
  'scripts/lib/__tests__/mutation-diff.test.mjs scripts/lib/__tests__/mutation-evidence-score.test.mjs scripts/lib/__tests__/mutation-evidence-inputs.test.mjs scripts/lib/__tests__/mutation-evidence-report.test.mjs scripts/lib/__tests__/mutation-evidence.test.mjs scripts/lib/__tests__/mutation-inputs.test.mjs scripts/lib/__tests__/mutation-survivor-drafts.test.mjs scripts/lib/__tests__/billing-mutation-journeys.test.mjs',
  'scripts/lib/__tests__/mutation-source.test.mjs scripts/lib/__tests__/mutation-heatmap-scores.test.mjs scripts/lib/__tests__/coverage-surface-tokens.test.mjs',
  'scripts/lib/__tests__/mutation-score-floor.test.mjs',
  'scripts/lib/__tests__/mutation-floor-intake.test.mjs',
  'scripts/lib/__tests__/mutation-diff-workflow.test.mjs scripts/lib/__tests__/mutation-ui-target-workflow.test.mjs',
  'scripts/lib/__tests__/component-certificate-admission.test.mjs',
  'scripts/lib/__tests__/component-certificate-workflow.test.mjs',
  'scripts/lib/__tests__/component-certificate-delivery.test.mjs',
  'scripts/lib/__tests__/component-certificate-ordering.test.mjs',
  'scripts/lib/__tests__/component-certificate-producer.test.mjs',
  'scripts/lib/__tests__/component-story-completion.test.mjs',
  'scripts/lib/__tests__/component-story-completion.size500-2.test.mjs',
  'scripts/lib/__tests__/storybook-certification-matrix.test.mjs',
  'scripts/lib/__tests__/mutation-sweep.test.mjs',
  'scripts/lib/__tests__/mutation-lifecycle.test.mjs',
  'scripts/lib/__tests__/mutation-sweep-timeout.test.mjs',
  'scripts/lib/__tests__/mutation-sweep-file-issues.test.mjs',
  'scripts/lib/__tests__/test-quality-rank.test.mjs',
  'scripts/lib/__tests__/test-hygiene-scope.test.mjs',
  'scripts/lib/__tests__/knip-web-tooling.test.mjs',
  'scripts/lib/__tests__/actions-cache-supersede.test.mjs',
  'scripts/lib/__tests__/next-build-cache-contract.test.mjs scripts/lib/__tests__/next-build-benchmark.test.mjs scripts/lib/__tests__/ci-workspace-setup.test.mjs',
  'scripts/lib/__tests__/next-build-cache-contract.test.mjs scripts/lib/__tests__/next-build-benchmark.test.mjs',
  'scripts/lib/__tests__/node-compile-cache-workflow-contract.test.mjs',
  'scripts/lib/__tests__/ci-dependency-workspace.test.mjs',
  'scripts/lib/__tests__/agent-branch-pattern.test.mjs scripts/lib/__tests__/apple-post-queue-selection.test.mjs',
  'scripts/lib/__tests__/authenticated-performance-graduation.test.mjs',
  'scripts/lib/__tests__/performance-gate-lanes.test.mjs',
  'scripts/lib/__tests__/auto-ready-green-drafts.test.mjs',
  'scripts/lib/__tests__/undraft-hold-signals.test.mjs',
  'scripts/lib/__tests__/stale-branch-sweep.test.mjs scripts/lib/__tests__/release-flags.test.mjs scripts/lib/__tests__/release-flag-removal.test.mjs',
  'scripts/lib/__tests__/changelog-parser.test.mjs',
  'scripts/lib/__tests__/changelog-publication-recovery.test.mjs',
  'scripts/lib/__tests__/ci-worker-revert.test.mjs',
  'scripts/lib/__tests__/ci-script-test-inventory.test.mjs',
  'scripts/lib/__tests__/no-wall-clock-assertions.test.mjs',
  'scripts/lib/__tests__/run-actionlint.test.mjs',
  'scripts/lib/__tests__/guardrail-inputs.test.mjs',
  'scripts/lib/__tests__/vitest-orphan-inventory.test.mjs',
  'scripts/lib/__tests__/gate-config-consistency.test.mjs',
  'scripts/lib/__tests__/claim-dogfood-report.test.mjs',
  'scripts/lib/__tests__/claim-test-environment.test.mjs',
  'scripts/lib/__tests__/codeowners-drift.test.mjs',
  'scripts/lib/__tests__/component-comparative-quality-bar.test.mjs',
  'scripts/lib/__tests__/daily-changelog.test.mjs',
  'scripts/lib/__tests__/daily-changelog-publication.test.mjs',
  'scripts/lib/__tests__/daily-changelog-editorial-publication.test.mjs',
  'scripts/lib/__tests__/changelog-staleness.test.mjs',
  'scripts/lib/__tests__/changelog-source-guard.test.mjs scripts/lib/__tests__/changelog-writing-check.test.mjs scripts/lib/__tests__/changelog-audience.test.mjs',
  'scripts/lib/__tests__/attach-changelog-writer-proof.test.mjs',
  'scripts/lib/__tests__/attach-changelog-writer-proof-head-guard.test.mjs',
  'scripts/lib/__tests__/delivery-control-receipts-workflow.test.mjs',
  'scripts/lib/__tests__/design-surface-census.test.mjs',
  'scripts/lib/__tests__/main-health.test.mjs',
  'scripts/lib/__tests__/main-tracked-byte-headroom.test.mjs',
  'scripts/lib/__tests__/surface-recertify.test.mjs',
  'scripts/lib/__tests__/shrink-only-baseline.test.mjs',
  'scripts/lib/__tests__/queue-drift-guards.test.mjs',
  'scripts/lib/__tests__/doc-freshness.test.mjs',
  'scripts/lib/__tests__/flaky-test-filing.test.mjs',
  'scripts/lib/__tests__/gbrain-pool-env.test.mjs',
  'scripts/lib/__tests__/github-installation-quota.test.mjs scripts/lib/__tests__/scorecard-push-gate.test.mjs',
  'scripts/lib/__tests__/github-rate-limit.test.mjs',
  'scripts/lib/__tests__/github-release-asset.test.mjs',
  'scripts/lib/__tests__/help-center-recertification-workflow.test.mjs',
  'scripts/lib/__tests__/isolated-ui-docs-policy.test.mjs',
  'scripts/lib/__tests__/learning-evidence.test.mjs',
  'scripts/lib/__tests__/lesson-compilation.test.mjs',
  'scripts/lib/__tests__/m2-revenue-path-canary-intake.test.mjs',
  'scripts/lib/__tests__/synthetic-monitoring-plan.test.mjs',
  'scripts/lib/__tests__/remediation-detector-plans.test.mjs scripts/lib/__tests__/billing-sync-intake-breakdown.test.mjs',
  'scripts/lib/__tests__/linear-sync-on-merge.test.mjs scripts/lib/__tests__/linear-merge-receipt.test.mjs',
  'scripts/lib/__tests__/linear-sync-on-merge.test.mjs',
  'scripts/lib/__tests__/automation-liveness-build-info-retry.test.mjs scripts/lib/__tests__/automation-liveness-outcome-sweep.test.mjs scripts/lib/__tests__/automation-liveness-production-continuity.test.mjs scripts/lib/__tests__/cost-anomaly-catchup.test.mjs scripts/lib/__tests__/prod-blocking-shipping-handoff.test.mjs scripts/lib/__tests__/automation-liveness-vercel-error-streak.test.mjs',
  'scripts/lib/__tests__/outcome-sweep-proof.test.mjs',
  'scripts/lib/__tests__/docs-deploy-intake-quota.test.mjs',
  'scripts/lib/__tests__/linear-rate-limit-retry.test.mjs',
  'scripts/lib/__tests__/mac-runner-route-contract.test.mjs',
  'scripts/lib/__tests__/mac-lane-script.test.mjs',
  'scripts/lib/__tests__/main-release-readiness.test.mjs scripts/lib/__tests__/main-release-readiness-pages.test.mjs scripts/lib/__tests__/staging-lead-time.test.mjs scripts/lib/__tests__/merge-group-proof.test.mjs scripts/lib/__tests__/merge-group-lighthouse-off-mg.test.mjs scripts/lib/__tests__/merge-group-mq-minutes-path-gate.test.mjs',
  'scripts/lib/__tests__/pr-comment-analysis.test.mjs',
  'scripts/lib/__tests__/pr-liveness.test.mjs',
  'scripts/lib/__tests__/postdeploy-probes-workflow.test.mjs scripts/lib/__tests__/prod-cert-preview-target.test.mjs scripts/lib/__tests__/prod-cert-preview-workflow.test.mjs scripts/lib/__tests__/staging-checkout-evidence.test.mjs',
  'scripts/lib/__tests__/postdeploy-crawl-receipt.test.mjs',
  'scripts/lib/__tests__/golden-path-cert-reuse.test.mjs scripts/lib/__tests__/golden-path-step-scope.test.mjs scripts/lib/__tests__/golden-path-release-hold.test.mjs scripts/lib/__tests__/golden-path-cert-truth.test.mjs scripts/lib/__tests__/golden-path-commissioning.test.mjs',
  'scripts/lib/__tests__/golden-path-api-scope.test.mjs scripts/lib/__tests__/pr-visual-operator-routing.test.mjs',
  'scripts/lib/__tests__/golden-path-new-user-walk.test.mjs',
  'scripts/lib/__tests__/postdeploy-cert-after-pen.test.mjs',
  'scripts/lib/__tests__/pr-preparation-safety.test.mjs',
  'scripts/lib/__tests__/production-environment-secrets.test.mjs',
  'scripts/lib/__tests__/alias-gate-certified-routes.test.mjs',
  'scripts/lib/__tests__/staged-alias-perf-intake.test.mjs',
  'scripts/lib/__tests__/alias-ledger-unreadable-intake.test.mjs',
  'scripts/lib/__tests__/pre-push-gate.test.mjs',
  'scripts/lib/__tests__/resolve-repo-node-autofetch.test.mjs',
  'scripts/lib/__tests__/preflight-depth.test.mjs',
  'scripts/lib/__tests__/production-unbound-repair-attestation.test.mjs',
  'scripts/lib/__tests__/projected-tree-budget.test.mjs',
  'scripts/lib/__tests__/promotion-journey-evidence.test.mjs scripts/lib/__tests__/golden-path-staging-gate.test.mjs scripts/lib/__tests__/staging-gate-runtime.test.mjs',
  'scripts/lib/__tests__/promotion-journey-evidence.test.mjs scripts/lib/__tests__/golden-path-staging-gate.test.mjs',
  'scripts/lib/__tests__/qa-swarm.test.mjs',
  'scripts/lib/__tests__/queue-deferred-release.test.mjs',
  'scripts/lib/__tests__/ratchet-core.test.mjs',
  'scripts/lib/__tests__/domain-expiry.test.mjs',
  'scripts/lib/__tests__/ai-routing-drift.test.mjs',
  'scripts/lib/__tests__/credentials-registry.test.mjs scripts/lib/__tests__/credentials-registry-runway8768.test.mjs',
  'scripts/lib/__tests__/credentials-spend-check.test.mjs',
  'scripts/lib/__tests__/lanes-linear-status.test.mjs',
  'scripts/lib/__tests__/spend-expiry-status.test.mjs',
  'scripts/lib/__tests__/secrets-tooling.test.mjs',
  'scripts/lib/__tests__/capacity-registry.test.mjs',
  'scripts/lib/__tests__/remediation-sweep.test.mjs scripts/lib/__tests__/remediation-description.test.mjs scripts/lib/__tests__/remediation-plan-intake.test.mjs',
  'scripts/lib/__tests__/linear-issue-evidence.test.mjs',
  'scripts/lib/__tests__/remediation-sweep-workflow-contract.test.mjs',
  'scripts/lib/__tests__/repository-docs-ratchet.test.mjs',
  'scripts/lib/__tests__/remediation-reopen.test.mjs',
  'scripts/lib/__tests__/golden-path-nightly.test.mjs',
  'scripts/lib/__tests__/golden-path-source-scope.test.mjs scripts/lib/__tests__/golden-path-source-scope-edges.test.mjs',
  'scripts/lib/__tests__/rolling-ci-hosted-writer.test.mjs',
  'scripts/lib/__tests__/rolling-ci-learning.test.mjs',
  'scripts/lib/__tests__/rolling-ci-pipeline.test.mjs',
  'scripts/lib/__tests__/rolling-ci-remediation-concurrency.test.mjs',
  'scripts/lib/__tests__/safe-pr-remediation.test.mjs',
  'scripts/lib/__tests__/pnpm-build-allowlist.test.mjs',
  'scripts/lib/__tests__/merge-to-live.test.mjs',
  'scripts/lib/__tests__/scope-governor.test.mjs',
  'scripts/lib/__tests__/optional-destructured-dependency-repair.test.mjs',
  'scripts/lib/__tests__/scripts-typecheck-default-options.test.mjs',
  'scripts/lib/__tests__/scripts-typecheck.test.mjs',
  'scripts/lib/__tests__/seo-certify-workflow-contract.test.mjs',
  'scripts/lib/__tests__/sparse-checkout-import-closure.test.mjs',
  'scripts/lib/__tests__/manual-queue-jumps.test.mjs',
  'scripts/lib/__tests__/compounding-queue-jump.test.mjs scripts/lib/__tests__/ci-pin-bump.test.mjs scripts/lib/__tests__/security-fast-track.test.mjs scripts/lib/__tests__/security-pr-lane.test.mjs',
  'scripts/lib/__tests__/shipping-slo-collector.test.mjs',
  'scripts/lib/__tests__/shipping-slo-ranked-intake.test.mjs',
  'scripts/lib/__tests__/shipping-slo.test.mjs scripts/lib/__tests__/shipping-slo-freshness.test.mjs',
  'scripts/lib/__tests__/shipping-slo-snapshot.test.mjs',
  'scripts/lib/__tests__/shipping-slo-history.test.mjs',
  'scripts/lib/__tests__/shipping-slo-dora.test.mjs scripts/lib/__tests__/scoreboard-status.test.mjs scripts/lib/__tests__/summer-pickup-share.test.mjs scripts/lib/__tests__/stage-collect-feed.test.mjs',
  'scripts/lib/__tests__/shipping-slo-queue-removal.test.mjs',
  'scripts/lib/__tests__/stage-collect-linear.test.mjs',
  'scripts/lib/__tests__/stage-derive.test.mjs scripts/lib/__tests__/stage-production-receipts.test.mjs',
  'scripts/lib/__tests__/stage-events.test.mjs',
  'scripts/lib/__tests__/stale-pr-base-sha.test.mjs',
  'scripts/lib/__tests__/story-coverage-ratchet.test.mjs',
  'scripts/lib/__tests__/tracker.test.mjs',
  'scripts/lib/__tests__/typecheck-singleflight-diagnostics.test.mjs',
  'scripts/lib/__tests__/typecheck-singleflight.test.mjs',
  'scripts/lib/__tests__/typecheck-performance.test.mjs scripts/lib/__tests__/ci-typecheck-overlap.test.mjs scripts/lib/__tests__/ci-typecheck-telemetry.test.mjs',
  'scripts/lib/__tests__/ui-story-coverage-policy.test.mjs',
  'scripts/lib/__tests__/ci-fast-pr-structural-guards.test.mjs',
  'scripts/lib/__tests__/ci-fast-trusted-base.test.mjs',
  'scripts/lib/__tests__/ci-fixture-annotations.test.mjs',
  'scripts/lib/__tests__/ci-lanes-selftest-guard.test.mjs',
  'scripts/lib/__tests__/ci-release-import-closure.test.mjs',
  'scripts/lib/__tests__/public-feed-qualification.test.mjs',
  'scripts/lib/__tests__/pr-stack.test.mjs scripts/lib/__tests__/pr-targets-main-contract.test.mjs scripts/lib/__tests__/unstack-merged-parent.test.mjs',
  'scripts/lib/__tests__/vercel-branch-exclusions.test.mjs',
  'scripts/lib/__tests__/ci-unit-selection.test.mjs',
  'scripts/lib/__tests__/merge-group-fail-fast.test.mjs',
  'scripts/lib/__tests__/merge-group-local-evidence.test.mjs',
  'scripts/lib/__tests__/skill-pack-review-gate.test.mjs',
  'scripts/lib/__tests__/merge-group-token-budget.test.mjs scripts/lib/__tests__/merge-group-typecheck-lint-reuse.test.mjs scripts/lib/__tests__/merge-group-proof-shadow.test.mjs scripts/lib/__tests__/migration-guard-range.test.mjs',
  'scripts/lib/__tests__/merge-group-dead-run-sweep.test.mjs',
  'scripts/lib/__tests__/sentry-validation-observation.test.mjs',
  'scripts/lib/__tests__/external-api-guard.test.mjs',
  'scripts/lib/__tests__/mail-send-guard.test.mjs',
  'scripts/lib/__tests__/broadcast-send-gate.test.mjs',
  'scripts/lib/__tests__/source-validation-manifest.test.mjs',
  'scripts/lib/__tests__/model-id-guard.test.mjs scripts/lib/__tests__/metric-owners-guard.test.mjs scripts/lib/__tests__/stats.test.mjs',
  'scripts/lib/__tests__/ai-gateway-report.test.mjs',
  'scripts/lib/__tests__/ai-call-guard.test.mjs scripts/lib/__tests__/cost-hotpath-guard.test.mjs',
  'scripts/lib/__tests__/price-literal-guard.test.mjs scripts/lib/__tests__/entitlement-gate-guard.test.mjs',
  'scripts/lib/__tests__/hermetic-ci-guard.test.mjs',
  'scripts/lib/__tests__/wall-clock-test-guard.test.mjs',
  'scripts/lib/__tests__/subscription-cli-guard.test.mjs',
  'scripts/lib/__tests__/api-budget.test.mjs',
  'scripts/lib/__tests__/domain-write-guard.test.mjs',
  'scripts/lib/__tests__/screen-audit-receipts.test.mjs',
  'scripts/lib/__tests__/component-certificate.test.mjs scripts/lib/__tests__/component-certificate-discovery.test.mjs scripts/lib/__tests__/component-story-workers.test.mjs scripts/lib/__tests__/component-story-inventory.test.mjs scripts/lib/__tests__/screen-cert-repair.test.mjs scripts/lib/__tests__/component-render-inputs.test.mjs scripts/lib/__tests__/component-render-receipts.test.mjs scripts/lib/__tests__/ds-cert-loop.test.mjs',
  'scripts/lib/__tests__/verify-patched-dependencies.test.mjs',
  'scripts/lib/__tests__/incident-dedupe.test.mjs',
  'scripts/lib/__tests__/ci-capacity.test.mjs',
  'scripts/lib/__tests__/tooling-health.test.mjs',
  'scripts/lib/__tests__/ops-tick.test.mjs',
  'scripts/lib/__tests__/merge-queue-speed.test.mjs',
  'scripts/lib/__tests__/merge-queue-cancel-causes.test.mjs', // JOV-13109 MQ cancel causes.
  'scripts/lib/__tests__/source-qualification-receipt.test.mjs',
  'scripts/lib/__tests__/workers-inventory.test.mjs',
  'scripts/lib/__tests__/setup-pinned-node.test.mjs scripts/lib/__tests__/classify-cache-restore.test.mjs scripts/lib/__tests__/pr-visual-story-capture.test.mjs scripts/lib/__tests__/pr-visual-story-capture-hud-shipper.test.mjs scripts/lib/__tests__/pr-visual-story-capture-cert-states.test.mjs scripts/lib/__tests__/pr-visual-story-capture-size.test.mjs scripts/lib/__tests__/pr-visual-story-capture-registration.test.mjs',
  'scripts/lib/__tests__/screen-proof-resolver.transport-retry.test.mjs',
  'scripts/lib/__tests__/child-process.test.mjs',
  'scripts/lib/__tests__/sentry-autofix-recurrence-retry.test.mjs', // JOV-6813 marker-503 retry.
  'scripts/lib/__tests__/product-lane-docs-only.test.mjs',
  'scripts/lib/__tests__/structural-asserted-docs.test.mjs',
  'scripts/lib/__tests__/ci-copy-gate-base.test.mjs',
]);
export const SCRIPT_CONTRACT_VITEST_COMMAND = `pnpm exec vitest --root scripts --config vitest.config.mts run ${SCRIPT_CONTRACT_VITEST_TESTS.map(
  test => test.replace(/(^| )scripts\//gu, '$1')
).join(
  ' '
)} && pnpm exec vitest --root scripts --config vitest.config.mts run lib/__tests__/doc-freshness.test.mjs --coverage --coverage.include=lib/doc-review.mjs --coverage.include=lib/doc-freshness.mjs --coverage.reporter=text --coverage.reporter=json --coverage.reportsDirectory="\${RUNNER_TEMP:-/tmp}/jovie-document-review-coverage" --coverage.thresholds.perFile=true --coverage.thresholds.lines=90 --coverage.thresholds.branches=80 --coverage.thresholds.functions=90 && pnpm exec vitest --root scripts --config vitest.config.mts run lib/__tests__/daily-changelog.test.mjs lib/__tests__/daily-changelog-publication.test.mjs lib/__tests__/daily-changelog-receipts.test.mjs --coverage --coverage.include=lib/daily-changelog.mjs --coverage.include=lib/daily-changelog-publication.mjs --coverage.include=lib/daily-changelog-receipts.mjs --coverage.include=lib/daily-changelog-collector.mjs --coverage.reporter=text --coverage.reporter=json --coverage.reportsDirectory="\${RUNNER_TEMP:-/tmp}/jovie-changelog-coverage" --coverage.thresholds.perFile=true --coverage.thresholds.lines=85 --coverage.thresholds.branches=75 --coverage.thresholds.functions=82`;

const REPO_ROOT = process.cwd();
const selectedProductLanes = () =>
  new Set(
    (process.env.CI_PRODUCT_LANES || 'ios,mac,web,operations,cross-product')
      .split(',')
      .filter(Boolean)
  );

/** @typedef {{ catalogId: string | null, rows: object[], wallMs?: number, state?: string }} StructuralCommandReceipt */
/** @typedef {{ id: string, name: string, nextLocalCommand: string, status: 'success'|'failure'|'skipped', logExcerpt: string, durationMs: number, exitCode?: number, failureKind?: 'infrastructure' | 'runner-kill', structuralCommands?: StructuralCommandReceipt }} LaneResult */

const LANES = [
  {
    id: 'biome',
    name: 'Biome (lint + format)',
    nextLocalCommand: 'pnpm run biome:check',
    run: runBiome,
  },
  {
    id: 'eslint-server-boundaries',
    name: 'ESLint server boundaries',
    nextLocalCommand: 'pnpm --filter=@jovie/web run lint:server-boundaries',
    run: runEslintServerBoundaries,
  },
  {
    id: 'shadcn-lint-contracts',
    name: 'shadcn lint contracts',
    nextLocalCommand: 'pnpm --filter=@jovie/web run lint:shadcn-contracts',
    run: runShadcnLintContracts,
  },
  {
    id: 'typecheck',
    name: 'Typecheck',
    nextLocalCommand: 'pnpm run typecheck',
    run: runTypecheck,
  },
  {
    id: 'web-tests-typecheck',
    name: 'Web Tests Typecheck (shrink-only baseline)',
    nextLocalCommand: WEB_TESTS_TYPECHECK_COMMAND,
    run: runWebTestsTypecheck,
  },
  {
    id: 'web-stories-typecheck',
    name: 'Web Stories Typecheck (shrink-only baseline)',
    nextLocalCommand: WEB_STORIES_TYPECHECK_COMMAND,
    run: runWebStoriesTypecheck,
  },
  {
    id: 'scripts-typecheck',
    name: 'Scripts Typecheck (shrink-only baseline)',
    nextLocalCommand: 'pnpm run typecheck:scripts',
    run: runScriptsTypecheck,
  },
  {
    id: 'guardrails',
    name: 'Guardrails (proxy)',
    nextLocalCommand: 'pnpm next:proxy-guard',
    run: runGuardrails,
  },
  {
    id: 'design-system-source-ratchet',
    name: 'Design-system source identity ratchet',
    nextLocalCommand: 'pnpm design:source-count-ratchet',
    run: runDesignSystemSourceRatchet,
  },
  {
    id: 'design-exception-registry',
    name: 'Design exception registry',
    nextLocalCommand: 'pnpm design:exception-registry:check',
    run: runDesignExceptionRegistry,
  },
  {
    id: 'design-governance-enforcement',
    name: 'Design governance enforcement',
    nextLocalCommand:
      'pnpm design:authority:check && pnpm design:tokens:export:check && pnpm design:tokens-export:check && pnpm design:governance:audit && pnpm --filter @jovie/web run lint:touch-target && pnpm --filter @jovie/web run lint:ui-feel && pnpm --filter @jovie/web run lint:composite-field && pnpm --filter @jovie/web run lint:design-noise && pnpm --filter @jovie/web run lint:tooltip-shortcut && pnpm --filter @jovie/web run lint:layout-skeleton',
    run: runDesignGovernanceEnforcement,
  },
  {
    id: 'pen-token-parity',
    name: 'Pen token parity',
    nextLocalCommand: PEN_TOKEN_PARITY_COMMAND,
    run: runPenTokenParity,
  },
  {
    id: 'design-conformance',
    name: 'Design Conformance',
    nextLocalCommand: 'pnpm design:conformance:gate',
    run: runDesignConformance,
  },
  {
    id: 'ios-fast',
    name: 'iOS Fast Contract',
    nextLocalCommand: 'pnpm run ios:lint && pnpm run ios:app-store:test',
    run: runIosFast,
  },
  {
    id: 'profile-admission',
    name: 'Public Profile Admission',
    nextLocalCommand:
      'pnpm --filter @jovie/web exec vitest run --config=vitest.config.mts lib/profile/capture-dismissal-client.test.ts components/features/release/SmartLinkProviderButton.test.tsx tests/unit/api/profile/capture-dismissal.test.ts tests/unit/api/profile/pac-event.test.ts tests/unit/lib/rate-limit/config.test.ts tests/unit/lib/rate-limit/limiters.test.ts tests/unit/profile/ProfileHomeRail.test.tsx tests/unit/cookie-banner-fixes.test.tsx tests/unit/tracking/pac-events.test.ts components/features/profile/templates/PublicProfileLayoutShell.test.tsx components/features/profile/templates/ProfileDesktopSurface.test.tsx tests/unit/profile/profile-compact-template.test.tsx components/providers/QueryProvider.test.tsx --coverage --coverage.include="components/providers/QueryProvider.tsx" --coverage.include="components/features/profile/templates/{PublicProfileLayoutShell,ProfileDesktopSurface,ProfileCompactTemplate}.tsx" --coverage.reportsDirectory="${RUNNER_TEMP:-/tmp}/jovie-profile-admission-coverage" --coverage.thresholds.lines=75 --coverage.thresholds.branches=70 --coverage.thresholds.functions=60',
    run: runProfileAdmission,
  },
  {
    id: 'merge-group-guards',
    name: 'Merge-group unit guards',
    nextLocalCommand: MERGE_GROUP_GUARDS_COMMAND,
    run: runMergeGroupGuards,
  },
  {
    id: 'billing-coverage',
    name: 'Billing and fan-send coverage',
    nextLocalCommand: BILLING_COVERAGE_COMMAND,
    run: runBillingCoverage,
  },
  {
    id: 'copy-gate',
    name: 'Copy gate (changed customer-facing lines)',
    nextLocalCommand: COPY_GATE_COMMAND,
    run: runCopyGate,
  },
  {
    id: 'source-guards',
    name: 'Source-read guard contracts (changed inputs)',
    nextLocalCommand: SOURCE_GUARDS_COMMAND,
    run: runSourceGuards,
  },
  {
    id: 'node-runtime-contracts',
    name: 'Node runtime contracts',
    nextLocalCommand: NODE_RUNTIME_CONTRACT_COMMAND,
    run: runNodeRuntimeContracts,
  },
  {
    id: 'structural',
    name: 'Structural Contract',
    nextLocalCommand:
      'pnpm invariants:check && pnpm ci:harness:check && pnpm ci:control:test && pnpm ci:merge-queue:check && pnpm next:proxy-guard && pnpm tailwind:check && pnpm --filter=@jovie/web run lint:no-native-dialogs && pnpm --filter=@jovie/web run lint:seo && pnpm --filter=@jovie/web run lint:contrast-ratchet && pnpm design:shared-ui-visual-arbitrary:check && pnpm component-ship-gate && pnpm screen-registration-gate && pnpm doc:freshness:check && pnpm test:reliability-detectors' +
      ' && ' +
      MARKETING_CERTIFICATION_COMMAND +
      ' && ' +
      CERTIFICATION_KERNEL_COMMAND +
      ' && ' +
      ACQUISITION_CERTIFICATION_COMMAND +
      ' && ' +
      DESKTOP_RELEASE_COVERAGE_COMMAND +
      ' && ' +
      OFFLINE_FAILURE_COVERAGE_COMMAND,
    run: runStructural,
  },
];
const LANE_IDS = Object.freeze(LANES.map(lane => lane.id));

/**
 * The hosted workflow selects exactly one of these bounded groups. Keeping the
 * manifest here makes the split auditable and lets local callers omit the
 * selector to retain the historical all-lanes behavior.
 */
export const LANE_GROUPS = Object.freeze({
  typecheck: Object.freeze([
    'typecheck',
    'web-tests-typecheck',
    'web-stories-typecheck',
  ]),
  remaining: Object.freeze([
    'biome',
    'eslint-server-boundaries',
    'shadcn-lint-contracts',
    'scripts-typecheck',
    'guardrails',
    'design-system-source-ratchet',
    'design-exception-registry',
    'design-governance-enforcement',
    'pen-token-parity',
    'ios-fast',
    'billing-coverage',
    'copy-gate',
    'source-guards',
    'node-runtime-contracts',
    'structural',
  ]),
  // ci-fast (structural web) runs these in the background while its structural
  // web commands run. They were the two slowest cheap lanes left in remaining
  // (38s + 35s of a ~150s serial chain that outlasted remaining's structural
  // lane, merge-group run 36270458408); web finished ~100s before remaining.
  // merge-group-guards: repo-wide unit guards that used to run only in merge
  // groups, so PRs green on PR CI poisoned the queue (3 stalls, 2026-09-27).
  web: Object.freeze([
    'design-conformance',
    'profile-admission',
    'merge-group-guards',
  ]),
});

export const LANE_COMMANDS = Object.freeze(
  Object.fromEntries(LANES.map(lane => [lane.id, lane.nextLocalCommand]))
);

export function validateLaneGroups(groups, laneIds = LANE_IDS) {
  const knownLaneIds = new Set(laneIds);
  const seenLaneIds = new Map();
  const errors = [];

  if (!groups || typeof groups !== 'object' || Array.isArray(groups)) {
    throw new Error('CI fast lane groups must be an object');
  }

  for (const [groupId, selectedLaneIds] of Object.entries(groups)) {
    if (!Array.isArray(selectedLaneIds) || selectedLaneIds.length === 0) {
      errors.push(`${groupId}: group must contain at least one lane`);
      continue;
    }
    for (const laneId of selectedLaneIds) {
      if (!knownLaneIds.has(laneId)) {
        errors.push(`${groupId}: unknown lane ${laneId}`);
        continue;
      }
      const priorGroup = seenLaneIds.get(laneId);
      if (priorGroup) {
        errors.push(`${laneId}: duplicated in ${priorGroup} and ${groupId}`);
      } else {
        seenLaneIds.set(laneId, groupId);
      }
    }
  }

  for (const laneId of knownLaneIds) {
    if (!seenLaneIds.has(laneId)) {
      errors.push(`${laneId}: missing from lane groups`);
    }
  }

  if (errors.length > 0) {
    throw new Error(`Invalid CI fast lane groups: ${errors.join('; ')}`);
  }
  return true;
}

validateLaneGroups(LANE_GROUPS);
export function selectLanes(groupId) {
  // Local callers historically ran the complete cluster with no selector.
  if (groupId === undefined) return LANES;
  if (typeof groupId !== 'string' || groupId.trim() === '') {
    throw new Error('CI_FAST_LANE_GROUP must be a non-empty known group');
  }

  const selectedLaneIds = LANE_GROUPS[groupId];
  if (!selectedLaneIds) {
    throw new Error(
      `Unknown CI_FAST_LANE_GROUP ${JSON.stringify(groupId)}; expected one of ${Object.keys(LANE_GROUPS).join(', ')}`
    );
  }
  return selectedLaneIds.map(laneId => LANES.find(lane => lane.id === laneId));
}
function shell(command, opts = {}) {
  const result = spawnSync(command, {
    shell: true,
    cwd: REPO_ROOT,
    encoding: 'utf8',
    env: process.env,
    maxBuffer: 20 * 1024 * 1024,
    ...opts,
  });
  const stdout = result.stdout ?? '';
  const stderr = result.stderr ?? '';
  return {
    code: result.status ?? 1,
    output: `${stdout}${stderr}`,
  };
}

/**
 * Literal-argv twin of shell(). Changed filenames are attacker-adjacent input:
 * routing them through /bin/sh lets names like `$(cmd).ts` execute. Every
 * argument here reaches the child verbatim.
 */
function argv(command, args, opts = {}) {
  const result = spawnSync(command, args, {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    env: process.env,
    maxBuffer: 20 * 1024 * 1024,
    ...opts,
  });
  const stdout = result.stdout ?? '';
  const stderr = result.stderr ?? '';
  return {
    code: result.status ?? 1,
    output: `${stdout}${stderr}`,
  };
}

export const BILLING_PROVENANCE_COVERAGE_PATHS = Object.freeze([
  'apps/web/lib/entitlements/**',
  'apps/web/lib/stripe/customer-sync/**',
  'apps/web/lib/stripe/test-price-contract.ts',
  'apps/web/lib/stripe/test-price-contract.test.ts',
  'apps/web/tests/unit/lib/entitlements/**',
  'apps/web/tests/unit/lib/stripe/customer-sync.billing-info.test.ts',
]);

const FAN_SEND_SAFETY_COVERAGE_PATHS = [
  'apps/web/app/api/cron/send-release-notifications/**',
  'apps/web/lib/notifications/**',
  'apps/web/tests/lib/notifications/**',
  'apps/web/tests/unit/api/cron/send-release-notifications.test.ts',
  'apps/web/tests/unit/api/cron/schedule-release-notifications.test.ts',
  'apps/web/tests/unit/lib/entitlements-state-transitions.test.ts',
];

export function selectBillingCoverageCommands({
  event,
  provenanceFiles,
  fanSendFiles,
}) {
  const commands = [];

  // An unreadable diff fails closed and runs both focused suites. On a normal
  // PR, each suite runs only when its production/test surface changed.
  if (
    event === 'workflow_dispatch' ||
    provenanceFiles === null ||
    provenanceFiles.length > 0
  ) {
    commands.push(BILLING_PROVENANCE_COVERAGE_COMMAND);
  }
  if (
    event === 'workflow_dispatch' ||
    fanSendFiles === null ||
    fanSendFiles.length > 0
  ) {
    commands.push(FAN_SEND_SAFETY_COVERAGE_COMMAND);
  }

  return commands;
}

export function runBillingCoverage() {
  const { eventName: event } = readCiContext(process.env);
  const provenanceFiles =
    event === 'workflow_dispatch'
      ? null
      : changedFiles(BILLING_PROVENANCE_COVERAGE_PATHS);
  const fanSendFiles =
    event === 'workflow_dispatch'
      ? null
      : changedFiles(FAN_SEND_SAFETY_COVERAGE_PATHS);
  const commands = selectBillingCoverageCommands({
    event,
    provenanceFiles,
    fanSendFiles,
  });

  if (commands.length === 0) {
    return {
      code: 0,
      output:
        'Billing coverage skipped (no billing or fan-send files changed)\n',
      skipped: true,
    };
  }

  let combined = '';
  for (const command of commands) {
    const result = shell(command);
    combined += result.output;
    if (result.code !== 0) return { code: result.code, output: combined };
  }
  return { code: 0, output: combined };
}

export function selectNodeRuntimeContractCommands({ event, runtimeFiles }) {
  if (
    event === 'workflow_dispatch' ||
    !Array.isArray(runtimeFiles) ||
    runtimeFiles.length > 0
  ) {
    return [NODE_RUNTIME_CONTRACT_COMMAND];
  }
  return [];
}

function runNodeRuntimeContracts() {
  const { eventName: event } = readCiContext(process.env);
  const runtimeFiles =
    event === 'workflow_dispatch'
      ? null
      : changedFiles(NODE_RUNTIME_CONTRACT_PATHS);
  const commands = selectNodeRuntimeContractCommands({ event, runtimeFiles });

  if (commands.length === 0) {
    return {
      code: 0,
      output:
        'Node runtime contracts skipped (no runtime contract files changed)\n',
      skipped: true,
    };
  }

  const result = shell(commands[0]);
  return { code: result.code, output: result.output };
}

/**
 * Delta copy gate: only lines this change adds are judged, so legacy copy debt
 * stays advisory while new slop, harm, legal, or ToS violations cannot land.
 * An unreadable diff fails closed.
 */
export function runCopyGate(
  cwd = REPO_ROOT,
  context = readCiContext(process.env)
) {
  const diffBase = changedFilesBase(cwd, context);
  const files = filesBetween(cwd, diffBase, COPY_GATE_PATHS, context);
  if (files === null) {
    return {
      code: 1,
      output: 'Copy gate: changed-file diff unreadable; failing closed\n',
    };
  }
  if (files.length === 0) {
    return {
      code: 0,
      output: 'Copy gate skipped (no customer-facing copy changed)\n',
      skipped: true,
    };
  }
  return argv(
    'pnpm',
    [
      'exec',
      'tsx',
      'packages/copy/cli.ts',
      'check',
      '--diff-base',
      diffBase,
      ...files,
    ],
    { cwd }
  );
}

/** @param {string} [cwd] @param {string} [immutableBase] */
export function listAllChangedFiles(cwd = REPO_ROOT, immutableBase) {
  return changedFiles([], cwd, immutableBase);
}
let cachedRepoLanes = null;
function repoLanes() {
  if (cachedRepoLanes) return cachedRepoLanes;
  const files = listAllChangedFiles();
  // Empty or unreadable diffs fail closed onto every lane so typed no-op
  // merge groups still run ci-fast against the combined head (JOV-5288).
  cachedRepoLanes =
    files === null || files.length === 0
      ? {
          runJovieProduct: true,
          runSymphonyControl: true,
          runSummerOps: true,
        }
      : classifyCiRepoLanes(files);
  return cachedRepoLanes;
}

/**
 * Files whose change can alter Biome's verdict on untouched files (config or
 * the pinned Biome version). Linting only the changed files would let a
 * formatter bump leave drift in every file the bump PR didn't touch (#18071).
 */
export const BIOME_TOOLCHAIN_FILES = Object.freeze([
  'biome.json',
  'biome.jsonc',
  'package.json',
  'pnpm-lock.yaml',
]);

export function biomeNeedsFullTree(changed) {
  return changed.some(file => BIOME_TOOLCHAIN_FILES.includes(file));
}

export function runBiome(cwd = REPO_ROOT) {
  const { eventName: event } = readCiContext(process.env);
  const toolchain = changedFiles([...BIOME_TOOLCHAIN_FILES], cwd);
  if (event !== 'workflow_dispatch' && !biomeNeedsFullTree(toolchain ?? [])) {
    const files = changedFiles(
      [
        '*.ts',
        '*.tsx',
        '*.js',
        '*.jsx',
        '*.json',
        '*.mts',
        '*.mjs',
        ':(exclude)**/package-lock.json',
        ':(exclude).claude/settings.json',
        ':(exclude).claude/skills/**',
      ],
      cwd
    );
    if (files && files.length === 0) {
      return { code: 0, output: 'No lintable files changed\n', skipped: false };
    }
    if (files && files.length > 0) {
      return argv(
        'pnpm',
        [
          'biome',
          'ci',
          '--reporter=github',
          '--no-errors-on-unmatched',
          '--',
          ...files.map(f => (f.startsWith('-') ? `./${f}` : f)),
        ],
        { cwd }
      );
    }
  }
  return shell('pnpm biome ci --reporter=github .');
}

function runShadcnLintContracts() {
  return shell('pnpm --filter=@jovie/web run lint:shadcn-contracts');
}

export function runEslintServerBoundaries(cwd = REPO_ROOT) {
  const { eventName: event } = readCiContext(process.env);
  if (event !== 'workflow_dispatch') {
    const files = changedFiles(
      [
        'apps/web/*.ts',
        'apps/web/*.tsx',
        'apps/web/**/*.ts',
        'apps/web/**/*.tsx',
      ],
      cwd
    );
    if (files && files.length === 0) {
      return {
        code: 0,
        output: 'No server-boundary TypeScript files changed\n',
        skipped: false,
      };
    }
    if (files && files.length > 0) {
      return argv(
        'pnpm',
        [
          '--filter=@jovie/web',
          'run',
          'lint:server-boundaries',
          '--',
          ...files,
        ],
        { cwd }
      );
    }
  }
  return shell('pnpm --filter=@jovie/web run lint:server-boundaries');
}

/**
 * Shared PR preselection: a 'false' run_jovie_typecheck receipt (written by
 * ci-path-changes) means no typecheck graph inputs changed on this PR.
 */
function typecheckReceiptSkip() {
  const { eventName: event } = readCiContext(process.env);
  if (
    event === 'pull_request' &&
    process.env.CI_FAST_RUN_JOVIE_TYPECHECK === 'false'
  ) {
    return {
      code: 0,
      output:
        'No TypeScript graph files changed (ci-path-changes preselection)\n',
      skipped: true,
    };
  }
  return null;
}

const timedCompiler = compilerTimer('ci-peak-kb=%M');

function runTypecheck() {
  // --force is mandatory (JOV-3499). Gate guard scans this file + ci.yml.
  const { eventName: event } = readCiContext(process.env);
  const receiptSkip = typecheckReceiptSkip();
  if (receiptSkip) return receiptSkip;
  if (event !== 'workflow_dispatch' && !repoLanes().runJovieProduct) {
    return {
      code: 0,
      output: 'Jovie product typecheck skipped (no product files changed)\n',
      skipped: true,
    };
  }
  if (event === 'pull_request') {
    const files = listAllChangedFiles();
    if (files && !files.some(file => affectsJovieTypecheck(file))) {
      return {
        code: 0,
        output: 'No TypeScript graph files changed\n',
        skipped: true,
      };
    }
  }
  return shellAsync(
    process.env.GITHUB_ACTIONS === 'true'
      ? `${timedCompiler} pnpm turbo typecheck --affected --force --log-prefix=task --output-logs=full -- --extendedDiagnostics`
      : 'pnpm turbo typecheck --affected --force',
    typecheckEnvironment()
  );
}

function runWebTestsTypecheck() {
  // The shrink-only apps/web test graph (tests/, scripts/, allowJs helpers)
  // rotted while nothing in CI ran it. Source-PR preselection
  // (run_jovie_typecheck) already counts its JS and baseline inputs via
  // affectsWebTestTypecheck, so a 'false' receipt means none changed.
  const { eventName: event } = readCiContext(process.env);
  const receiptSkip = typecheckReceiptSkip();
  if (receiptSkip) return receiptSkip;
  if (event !== 'workflow_dispatch' && !repoLanes().runJovieProduct) {
    return {
      code: 0,
      output: 'Web tests typecheck skipped (no product files changed)\n',
      skipped: true,
    };
  }
  if (event === 'pull_request') {
    const files = listAllChangedFiles();
    if (files && !files.some(file => affectsWebTestTypecheck(file))) {
      return {
        code: 0,
        output: 'No web test typecheck inputs changed\n',
        skipped: true,
      };
    }
  }
  // Own lock so it overlaps app tsc instead of queueing behind it.
  return shellAsync(
    `TYPECHECK_SINGLEFLIGHT_DIR=.cache/typecheck-singleflight-tests ${process.env.GITHUB_ACTIONS === 'true' ? timedCompiler : ''} ${WEB_TESTS_TYPECHECK_COMMAND}`,
    process.env.GITHUB_ACTIONS === 'true'
      ? { ...process.env, WEB_TEST_TYPECHECK_DIAGNOSTICS: '1' }
      : process.env
  );
}

/**
 * Counts compiler work again with one checker, after every timed lane ended
 * (JOV-17914). The timed lanes keep all their checkers, so their time limits
 * mean what they always did, but that split makes their instantiation count
 * move when an unrelated edit reorders the files. Only the lane the ratchet
 * judges is counted. A count that fails, or misses a package, fails its lane.
 */
async function countTypecheckWork(results) {
  const lane = typecheckWorkLane(results);
  if (
    process.env.GITHUB_ACTIONS !== 'true' ||
    lane?.status !== 'success' ||
    Object.keys(lane.typecheckTelemetry.packages).length === 0
  ) {
    return;
  }
  const startedAt = Date.now();
  const outcome = await (lane.id === 'typecheck'
    ? shellAsync(
        `pnpm turbo typecheck --affected --force --log-prefix=task --output-logs=full -- ${WORK_COUNT_ARGS.join(' ')}`,
        typecheckEnvironment()
      )
    : shellAsync(WEB_TESTS_TYPECHECK_COMMAND, {
        ...process.env,
        TYPECHECK_SINGLEFLIGHT_DIR: '.cache/typecheck-singleflight-work-count',
        WEB_TEST_TYPECHECK_DIAGNOSTICS: '1',
        WEB_TEST_TYPECHECK_SHARDS: '1',
        WEB_TEST_TYPECHECK_WORK_COUNT: '1',
      }));
  const { missing, telemetry } = withWorkCount(
    lane.id,
    lane.typecheckTelemetry,
    outcome.output
  );
  lane.typecheckTelemetry = telemetry;
  const failed = outcome.code !== 0 || missing.length > 0;
  console.log(
    `[ci-fast] ${lane.id} work count: ${failed ? 'failure' : 'success'} (${formatLaneDuration(Date.now() - startedAt)})`
  );
  if (!failed) return;
  lane.status = 'failure';
  lane.exitCode = outcome.code || 1;
  lane.logExcerpt = `One-checker work count failed${missing.length ? `; no count for ${missing.join(', ')}` : ''}.\n${laneFailureExcerpt(lane.id, outcome.output)}`;
  const kills = detectRunnerKillsInLanes({ lanes: [lane] });
  if (kills.length) {
    lane.failureKind = 'runner-kill';
    annotateRunnerKillFailures(kills);
  } else annotateLaneFailure(lane, lane.logExcerpt, false);
  console.log(lane.logExcerpt);
}

function runWebStoriesTypecheck() {
  // Storybook story fixtures (*.stories.tsx) were excluded from
  // tsconfig.typecheck.json and never checked anywhere in CI — a story could
  // ship a fixture missing a required ViewModel field with no red signal
  // (guardrail gap, JOV-6975). Shrink-only baseline: same preselection as
  // web-tests-typecheck, since any .stories.tsx or component-source .tsx
  // change already satisfies affectsWebTestTypecheck.
  const { eventName: event } = readCiContext(process.env);
  const receiptSkip = typecheckReceiptSkip();
  if (receiptSkip) return receiptSkip;
  if (event !== 'workflow_dispatch' && !repoLanes().runJovieProduct) {
    return {
      code: 0,
      output: 'Web stories typecheck skipped (no product files changed)\n',
      skipped: true,
    };
  }
  if (event === 'pull_request') {
    const files = listAllChangedFiles();
    if (files && !files.some(file => affectsWebTestTypecheck(file))) {
      return {
        code: 0,
        output: 'No web stories typecheck inputs changed\n',
        skipped: true,
      };
    }
  }
  // Own lock so it overlaps the app and test tsc runs instead of queueing.
  return shellAsync(
    `TYPECHECK_SINGLEFLIGHT_DIR=.cache/typecheck-singleflight-stories ${WEB_STORIES_TYPECHECK_COMMAND}`
  );
}

function runScriptsTypecheck() {
  // JOV-4327: run the shrink-only scripts ratchet on every hydrated remaining
  // job. The TypeScript project imports files outside scripts/, and baseline or
  // resolver changes can alter its diagnostics without touching a path filter.
  return shell('pnpm run typecheck:scripts');
}

export { GUARDRAIL_OPERATIONS_TESTS };

/**
 * Guardrails mode for a diff: "full" (product lane on), "inputs" (only repo
 * files the guardrail checks read changed, so run the operations checks), or
 * "skip" (JOV-5288: Symphony/Summer-exclusive or unrelated diffs).
 */
export function guardrailsMode({ event = '', lanes }) {
  if (event === 'workflow_dispatch' || lanes.runJovieProduct) return 'full';
  return lanes.runGuardrailInputs ? 'inputs' : 'skip';
}

function runGuardrails() {
  // Exclusive Symphony/Summer diffs must not wait on Jovie product guardrails
  // (JOV-5288). Product-lane selection still slices remaining work when the
  // product lane is on.
  const { eventName: event } = readCiContext(process.env);
  const mode = guardrailsMode({ event, lanes: repoLanes() });
  if (mode === 'skip') {
    return {
      code: 0,
      output: 'Guardrails skipped (no Jovie product files changed)\n',
      skipped: true,
    };
  }
  const base = readCiContext(process.env).baseRef || 'main';
  const originBase = immutableLaneBase ?? `origin/${base}`;
  const selected = selectedProductLanes();
  // Input-only diffs (docs/rules the checks read) run just the operations
  // checks that read them; every input flows through that lane.
  if (mode === 'inputs') selected.add('operations');
  const parts = [
    ...(selected.has('mac')
      ? [
          `node scripts/desktop-release-guard.mjs --base ${JSON.stringify(originBase)}`,
        ]
      : []),
    ...(selected.has('cross-product')
      ? [
          `node scripts/version-fanout-guard.mjs --base ${JSON.stringify(originBase)}`,
          'node scripts/version-check.mjs',
        ]
      : []),
    ...(selected.has('operations')
      ? [
          'node scripts/design-authority-guard.mjs',
          'node --test scripts/dev-loop-latency.test.mjs',
          // Exercise retention executables and subprocess coverage before other guards.
          'node --test --test-timeout=45000 --experimental-test-coverage --test-coverage-include="scripts/*retention.mjs" --test-coverage-lines=75 --test-coverage-functions=70 --test-coverage-branches=75 scripts/local-runtime-retention.test.mjs scripts/generated-artifact-retention.test.mjs scripts/cleanup-safety.test.mjs scripts/setup-cache-cleanup.test.mjs',
          'pnpm design:logo-assets:check',
          `node --test ${GUARDRAIL_OPERATIONS_TESTS.join(' ')}`,
        ]
      : []),
    ...(selected.has('web')
      ? ['node apps/web/scripts/next-proxy-guard.mjs']
      : []),
  ];
  if (parts.length === 0)
    return {
      code: 0,
      output: 'No guardrail product lane selected\n',
      skipped: true,
    };
  let combined = '';
  for (const cmd of parts) {
    const result = shell(cmd);
    combined += result.output;
    if (result.code !== 0) return { code: result.code, output: combined };
  }
  return { code: 0, output: combined };
}

function runDesignSystemSourceRatchet() {
  const { eventName: event } = readCiContext(process.env);
  if (event !== 'workflow_dispatch' && !repoLanes().runJovieProduct) {
    return {
      code: 0,
      output:
        'Design-system source ratchet skipped (no Jovie product files changed)\n',
      skipped: true,
    };
  }
  const selected = selectedProductLanes();
  if (!selected.has('web')) {
    return {
      code: 0,
      output: 'No web product lane selected\n',
      skipped: true,
    };
  }
  return shell(LANE_COMMANDS['design-system-source-ratchet']);
}

function runDesignExceptionRegistry() {
  const { eventName: event } = readCiContext(process.env);
  if (event !== 'workflow_dispatch' && !repoLanes().runJovieProduct) {
    return {
      code: 0,
      output:
        'Design exception registry skipped (no Jovie product files changed)\n',
      skipped: true,
    };
  }
  const selected = selectedProductLanes();
  if (!selected.has('web')) {
    return {
      code: 0,
      output: 'No web product lane selected\n',
      skipped: true,
    };
  }
  return shell(LANE_COMMANDS['design-exception-registry']);
}

function runDesignGovernanceEnforcement() {
  const { eventName: event } = readCiContext(process.env);
  if (event !== 'workflow_dispatch' && !repoLanes().runJovieProduct) {
    return {
      code: 0,
      output:
        'Design governance enforcement skipped (no Jovie product files changed)\n',
      skipped: true,
    };
  }
  const selected = selectedProductLanes();
  if (!selected.has('web')) {
    return {
      code: 0,
      output: 'No web product lane selected\n',
      skipped: true,
    };
  }
  return shell(LANE_COMMANDS['design-governance-enforcement']);
}

function runPenTokenParity() {
  const { eventName: event } = readCiContext(process.env);
  if (event !== 'workflow_dispatch' && !repoLanes().runJovieProduct) {
    return {
      code: 0,
      output: 'Pen token parity skipped (no Jovie product files changed)\n',
      skipped: true,
    };
  }
  return shell(PEN_TOKEN_PARITY_COMMAND);
}

/**
 * @typedef {object} DesignConformanceOpts
 * @property {string[] | null} [changedFileList]
 * @property {(command: string) => {code: number, output: string, skipped?: boolean}} [execute]
 */

/** @param {DesignConformanceOpts} [opts] */
export function runDesignConformance(opts) {
  const options = opts ?? {};
  const execute = options.execute;
  const { eventName: event } = readCiContext(process.env);
  if (event === 'workflow_dispatch') {
    return (execute ?? shell)(LANE_COMMANDS['design-conformance']);
  }

  const files =
    'changedFileList' in options
      ? options.changedFileList
      : listAllChangedFiles();
  if (files === null) {
    return {
      code: 1,
      output: 'Design conformance failed: changed files unavailable\n',
    };
  }

  if (!selectDesignConformanceChecks(files).applicable) {
    return {
      code: 0,
      output: 'Design conformance skipped (no design-domain files changed)\n',
      skipped: true,
    };
  }

  return (execute ?? shell)(LANE_COMMANDS['design-conformance']);
}

function runIosFast() {
  const files = changedFiles([
    'apps/ios/**',
    'fastlane/**',
    'Gemfile',
    'Gemfile.lock',
    'scripts/ios-best-practices-lint.sh',
    'apps/web/design/ziawi-color-sot.json',
    'apps/web/styles/design-system.css',
    'scripts/invariants/native-spacing-scale*',
    'scripts/swift-arch/**',
    'apps/macos/**',
    '.github/workflows/ios-ci.yml',
    '.github/workflows/ios-testflight.yml',
  ]);
  if (files && files.length === 0) {
    return {
      code: 0,
      output: 'No iOS contract files changed\n',
      skipped: true,
    };
  }
  return shell(
    'node apps/ios/scripts/native-design-system.mjs && pnpm run ios:lint && pnpm run ios:app-store:test'
  );
}

function runProfileAdmission() {
  const { eventName: event } = readCiContext(process.env);
  if (event !== 'workflow_dispatch' && !repoLanes().runJovieProduct) {
    return {
      code: 0,
      output:
        'Public-profile admission skipped (no Jovie product files changed)\n',
      skipped: true,
    };
  }
  const files = changedFiles([
    ':(glob)apps/web/app/\\[username\\]/**',
    'apps/web/app/(marketing)/renders/profile-admission/**',
    'apps/web/app/api/profile/**',
    'apps/web/components/features/release/SmartLinkProviderButton.tsx',
    'apps/web/components/features/profile/**',
    'apps/web/components/providers/QueryProvider*',
    'apps/web/components/organisms/CookieBannerMount.tsx',
    'apps/web/components/organisms/CookieBannerSection.tsx',
    'apps/web/lib/cookies/**',
    'apps/web/lib/profile/**',
    'apps/web/lib/rate-limit/**',
    'apps/web/lib/tracking/pac-**',
    'apps/web/styles/design-system.css',
    'apps/web/tests/unit/profile/profile-compact-template.test.tsx',
    'apps/web/tests/e2e/profile-admission.spec.ts',
    'apps/web/tests/e2e/utils/public-profile-layout-invariant.ts',
    'apps/web/tests/e2e/profile/**',
    'apps/web/tests/e2e/public-profile-smoke.spec.ts',
    'apps/web/tests/e2e/utils/public-surface-**',
    'scripts/ci-fast-lanes.mjs',
  ]);
  if (files && files.length === 0) {
    return {
      code: 0,
      output: 'No public-profile admission files changed\n',
      skipped: true,
    };
  }

  return shell(LANE_COMMANDS['profile-admission']);
}

/**
 * Repo-wide source guards (design-system ratchets, metrics layer, the locked
 * Pen marketing chrome contract) plus the PR's own changed unit tests. The
 * full Unit Tests shards run only in merge groups, so without this a PR that
 * trips a guard or breaks its own test is green on PR CI and fails every
 * merge group behind it (JOV-5301, JOV-6904; locked-pen-chrome-contract
 * poisoned a batch on #19266).
 * @param {{execute?: (command: string) => ExecResult | Promise<ExecResult>, changed?: readonly string[], exists?: (file: string) => boolean}} [opts]
 */
export function runMergeGroupGuards({
  execute = shell,
  changed,
  exists = file => existsSync(resolve(REPO_ROOT, file)),
} = {}) {
  const { eventName: event } = readCiContext(process.env);
  if (event !== 'workflow_dispatch' && !repoLanes().runJovieProduct) {
    return {
      code: 0,
      output: 'Merge-group guards skipped (no Jovie product files changed)\n',
      skipped: true,
    };
  }
  const ownTests = (
    changed ??
    changedFiles(['apps/web/**/*.test.ts', 'apps/web/**/*.test.tsx']) ??
    []
  )
    .filter(file => !file.startsWith('apps/web/tests/e2e/') && exists(file))
    .map(file => shellQuote(file.replace(/^apps\/web\//, '')));
  return execute([LANE_COMMANDS['merge-group-guards'], ...ownTests].join(' '));
}

/** Quote a path for /bin/sh (route groups like `app/(profile-admission)/`). */
function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

export function shellAsync(command, env = process.env) {
  return runLaneProcess(command, env, REPO_ROOT);
}

/** Sized for GitHub ubuntu-latest (4 vCPU / 16 GB); CI web Vitest is 1 fork. */
export const STRUCTURAL_DEFAULT_CONCURRENCY = 3;

export function structuralConcurrency(value) {
  const parsed = Number(String(value ?? '').trim());
  return Number.isInteger(parsed) && parsed > 0
    ? parsed
    : STRUCTURAL_DEFAULT_CONCURRENCY;
}

/**
 * Measured long poles (2026-09-25 local 4 vCPU: 224s, 170s, 126s of a 913s
 * serial sum). Starting them first keeps the tail from waiting on one late
 * command. A stale entry only loses the head start; output order is unchanged.
 */
const STRUCTURAL_LONG_POLES = Object.freeze([
  'python3 -m pytest ',
  'pnpm invariants:check',
  // 2026-09-26 merge groups: 42s and 38s, the slowest web commands. List
  // order started the 42s one 16th of 22, so it set the web-only wall.
  'lib/__tests__/component-live-storybook-certification.test.mjs',
  'YoutubeThumbnailsLanding.test.tsx',
  // 2026-10-12 merge group 38247843089 (ci-fast remaining, wall 260s): the
  // lanes coverage pytest (174.5s) and the script-contract Vitest run (74.6s)
  // were the slowest commands, yet list order started the pytest last.
  'scripts/tests/test_lane_runner.py',
  'lib/__tests__/merge-group-failure-hold.test.mjs',
]);

const PACKAGE_DIRS = Object.freeze({ '@jovie/web': 'apps/web' });
/** Entry points whose child commands are invisible in package.json text. */
const OPAQUE_ENTRY_LOCKS = Object.freeze([
  // Runs scripts Vitest suites with the default scripts/coverage directory.
  ['scripts/run-affected-tests.mjs --control', 'coverage:scripts'],
  // Walks apps/web/** and lstat()s each listed file; a concurrent coverage
  // run in apps/web deletes files under apps/web/coverage mid-walk (ENOENT).
  [PLAYWRIGHT_RECEIPT_CI_TEST, 'coverage:apps/web'],
]);

export function packageScripts(dir) {
  try {
    const pkg = JSON.parse(
      readFileSync(resolve(REPO_ROOT, dir, 'package.json'), 'utf8')
    );
    return pkg.scripts ?? {};
  } catch {
    return {};
  }
}

/** Expand `pnpm [--filter X] [run] <script>` aliases into [dir, segment] pairs. */
function expandSegments(command, dir = '.', depth = 0) {
  const segments = [];
  for (const raw of command.split(/&&|\|\||;/u)) {
    const segment = raw.trim();
    const alias =
      /^pnpm(?:\s+--filter(?:=|\s+)(\S+))?(?:\s+run)?\s+([\w:-]+)$/u.exec(
        segment
      );
    const aliasDir = alias?.[1] ? PACKAGE_DIRS[alias[1]] : dir;
    const body = alias && aliasDir && packageScripts(aliasDir)[alias[2]];
    if (body && depth < 5) {
      segments.push(...expandSegments(body, aliasDir, depth + 1));
    } else {
      segments.push([dir, segment]);
    }
  }
  return segments;
}

function vitestRoot(dir, segment) {
  if (/--filter(?:=|\s+)@jovie\/web\b|--dir\s+apps\/web\b/u.test(segment)) {
    return 'apps/web';
  }
  if (/--root\s+scripts\b|--config\s+scripts\/vitest/u.test(segment)) {
    return 'scripts';
  }
  return dir;
}

/**
 * Shared writable state a structural command touches; commands sharing a lock
 * never overlap. Vitest cleans and rewrites its coverage reportsDirectory
 * (default `<root>/coverage`; relative dirs nest inside it), coverage.py data
 * is keyed by COVERAGE_FILE, and pytest owns the repo-root `.pytest_cache`
 * (unless `-p no:cacheprovider` turns the cache off for that invocation).
 */
export function structuralLocks(command) {
  const locks = new Set();
  for (const [dir, segment] of expandSegments(command)) {
    for (const [entry, lock] of OPAQUE_ENTRY_LOCKS) {
      if (segment.includes(entry)) locks.add(lock);
    }
    if (/\bvitest\b/u.test(segment) && /--coverage\b/u.test(segment)) {
      const reports = /--coverage\.reportsDirectory=("[^"]+"|\S+)/u
        .exec(segment)?.[1]
        ?.replaceAll('"', '');
      locks.add(
        reports && /^(?:\/|\$\{RUNNER_TEMP)/u.test(reports)
          ? `coverage:${reports}`
          : `coverage:${vitestRoot(dir, segment)}`
      );
    }
    for (const match of segment.matchAll(/COVERAGE_FILE=("[^"]+"|\S+)/gu)) {
      locks.add(`pycoverage:${match[1].replaceAll('"', '')}`);
    }
    // `python3 -m pytest` and `coverage run -m pytest` both write the shared
    // cache unless the cache plugin is disabled for that invocation.
    if (
      /(?:^|\s)-m pytest\b/u.test(segment) &&
      !/(?:^|\s)-p no:cacheprovider\b/u.test(segment)
    ) {
      locks.add('pytest-cache');
    }
  }
  return [...locks].sort();
}

/**
 * Run commands with bounded concurrency. Commands sharing a lock run one at a
 * time in list order. After the first failure no new command starts, but
 * in-flight commands finish. A synchronous executor completes before the next
 * command is considered, so it behaves exactly like the old serial loop.
 * `first` lists indexes (long poles) to start ahead of list order; they never
 * jump an earlier command that shares one of their locks. `stop` is consulted
 * before each start; once it returns true nothing new starts (in-flight
 * commands still finish) and the unstarted commands stay undefined.
 * `keepGoing: true` keeps starting commands after a failure (run-all) — the
 * first failure in list order still decides the exit code.
 * `onSettle(index, result)` fires when a command finishes, so callers can
 * stream output while later commands are still in flight.
 * @param {readonly string[]} commands
 * @param {{execute: (command: string) => ExecResult | Promise<ExecResult>, concurrency: number, locks?: readonly (readonly string[])[], first?: readonly number[], now?: () => number, stop?: () => boolean, keepGoing?: boolean, onSettle?: (index: number, result: ExecResult & {durationMs: number}) => void}} opts
 * @returns {Promise<(ExecResult & {durationMs: number} | undefined)[]>}
 * @typedef {{code: number, output: string}} ExecResult
 */
export function runCommandPool(commands, opts) {
  const { execute, concurrency } = opts;
  const keepGoing = opts.keepGoing === true;
  const locks = opts.locks ?? commands.map(() => []);
  const now = opts.now ?? Date.now;
  const results = new Array(commands.length);
  const first = new Set(opts.first ?? []);
  const pending = commands
    .map((_, index) => index)
    .sort((a, b) => Number(first.has(b)) - Number(first.has(a)) || a - b);
  const blocked = index =>
    locks[index].some(lock => held.has(lock)) ||
    pending.some(
      other => other < index && locks[other].some(l => locks[index].includes(l))
    );
  const held = new Set();
  let running = 0;
  let failed = false;
  let stopped = false;
  let pumping = false;
  let repump = false;

  return new Promise(resolveAll => {
    const finish = (index, startedAt, result) => {
      running -= 1;
      for (const lock of locks[index]) held.delete(lock);
      const code = Number.isInteger(result?.code) ? result.code : 1;
      results[index] = {
        code,
        output: String(result?.output ?? ''),
        durationMs: Math.max(0, now() - startedAt),
      };
      if (code !== 0) failed = true;
      opts.onSettle?.(index, results[index]);
      pump();
    };
    const start = index => {
      running += 1;
      for (const lock of locks[index]) held.add(lock);
      const startedAt = now();
      const onError = error =>
        finish(index, startedAt, {
          code: 1,
          output:
            error instanceof Error
              ? error.stack || error.message
              : String(error),
        });
      let result;
      try {
        result = execute(commands[index]);
      } catch (error) {
        onError(error);
        return;
      }
      if (result instanceof Promise) {
        result.then(value => finish(index, startedAt, value), onError);
      } else {
        finish(index, startedAt, result);
      }
    };
    const pump = () => {
      if (pumping) {
        repump = true;
        return;
      }
      pumping = true;
      do {
        repump = false;
        while (!(failed && !keepGoing) && !stopped && running < concurrency) {
          if (pending.length > 0 && opts.stop?.()) {
            stopped = true;
            break;
          }
          const slot = pending.findIndex(index => !blocked(index));
          if (slot === -1) break;
          start(pending.splice(slot, 1)[0]);
        }
      } while (repump);
      pumping = false;
      if (
        running === 0 &&
        (stopped || pending.length === 0 || (failed && !keepGoing))
      ) {
        resolveAll(results);
      }
    };
    pump();
  });
}

/** Markdown table of structural command wall times, slowest first. */
export function formatStructuralTimings(timings, wallMs) {
  if (!timings?.length) return '';
  const total = timings.reduce((sum, t) => sum + t.durationMs, 0);
  const seconds = ms => `${(ms / 1000).toFixed(1)}s`;
  const rows = [...timings]
    .sort((a, b) => b.durationMs - a.durationMs || a.index - b.index)
    .map(t => {
      const label = commandLabel(t.command, 100)
        .replaceAll('|', '\\|')
        .replaceAll('`', "'");
      const result = t.code === 0 ? 'pass' : `exit ${t.code}`;
      return `| ${t.index + 1} | ${seconds(t.durationMs)} | ${result} | \`${label}\` |`;
    });
  const wall = Number.isFinite(wallMs) ? `wall ${seconds(wallMs)}, ` : '';
  return [
    `#### Structural command timings (${wall}sum ${seconds(total)}, ${timings.length} commands)`,
    '',
    '| # | Time | Result | Command |',
    '| --- | --- | --- | --- |',
    ...rows,
  ].join('\n');
}

/**
 * ci-fast (remaining) runs this lane while its cheap lanes still run in the
 * background; their exit status lands in CI_FAST_STRUCTURAL_ABORT_STATUS_FILE.
 * A non-zero status keeps fail-fast: no further structural command starts and
 * the lane reports skipped, as when an earlier in-process lane failed. The
 * workflow's await step still fails the job on that status. A missing file
 * (lanes still running, or a job without background lanes) never aborts.
 */
export function earlierLaneFailed(
  statusFile = process.env.CI_FAST_STRUCTURAL_ABORT_STATUS_FILE
) {
  if (!statusFile || !failFastEnabled()) return false;
  try {
    return readFileSync(statusFile, 'utf8').trim() !== '0';
  } catch {
    return false;
  }
}

/** @param {{changedFileList?: readonly string[], concurrency?: number, execute?: (command: string) => ExecResult | Promise<ExecResult>, stop?: () => boolean}} [opts] */
export async function runStructural(opts = {}) {
  const execute = opts.execute ?? shellAsync;
  if (process.env.CI_FAST_SKIP_STRUCTURAL === 'true') {
    return {
      code: 0,
      output: 'Structural Contract skipped (path-gated)\n',
      skipped: true,
    };
  }

  const { eventName: event } = readCiContext(process.env);
  if (event !== 'workflow_dispatch') {
    const lanes =
      opts.changedFileList === undefined
        ? repoLanes()
        : classifyCiRepoLanes(opts.changedFileList);
    if (!lanes.runJovieProduct && !lanes.runSymphonyControl) {
      return {
        code: 0,
        output:
          'Structural skipped (Summer/ops only; no Jovie or Symphony suites)\n',
        skipped: true,
      };
    }
  }

  const selected = selectedProductLanes();
  // invariants:check lives in operationsParts, but invariant-scanned sources
  // such as apps/desktop/src/main.ts classify as mac/web only (#18182 reached
  // main red that way). Unreadable or empty diffs fail closed.
  const changed =
    event === 'workflow_dispatch'
      ? null
      : (opts.changedFileList ?? listAllChangedFiles());
  const invariantParts =
    !selected.has('operations') &&
    (selected.has('web') || selected.has('mac')) &&
    (!changed?.length || changed.some(file => isInvariantScannedPath(file)))
      ? ['pnpm invariants:check']
      : [];
  const operationsParts = [
    API_CLIENT_TS_COMMAND,
    API_CLIENT_PY_COMMAND,
    RESEARCH_TS_COMMAND,
    'node --test .github/scripts/publish-queue-junit.test.mjs scripts/record-quarantine-releases.test.mjs',
    'node --test .github/scripts/dependency-parity-evidence.test.mjs .github/scripts/staging-identity-read.test.mjs',
    'node --test --experimental-test-coverage --test-coverage-include=scripts/security/deepsec-native-controller.mjs --test-coverage-lines=95 --test-coverage-branches=85 --test-coverage-functions=95 scripts/security/deepsec-native-controller.test.mjs',
    'node --test --experimental-test-coverage --test-coverage-include=scripts/security/deepsec-native-reconcile.mjs --test-coverage-lines=95 --test-coverage-branches=85 --test-coverage-functions=95 scripts/security/deepsec-native-reconcile.test.mjs',
    'node --test --experimental-test-coverage --test-coverage-include=scripts/security/deepsec-native-run.mjs --test-coverage-lines=95 --test-coverage-branches=85 --test-coverage-functions=95 scripts/security/deepsec-native-run.test.mjs',
    'node --test --experimental-test-coverage --test-coverage-include=.github/scripts/staging-lane-carryover.mjs --test-coverage-lines=100 --test-coverage-branches=100 --test-coverage-functions=100 .github/scripts/staging-lane-carryover.test.mjs',
    'node --test --experimental-test-coverage --test-coverage-include=.github/scripts/canonical-staging-receipt.mjs --test-coverage-lines=100 --test-coverage-branches=95 --test-coverage-functions=100 .github/scripts/canonical-staging-receipt.test.mjs',
    'node --test --experimental-test-coverage --test-coverage-include=.github/scripts/vercel-on-demand-ledger.mjs --test-coverage-lines=90 --test-coverage-branches=80 --test-coverage-functions=90 .github/scripts/vercel-on-demand-ledger.test.mjs',
    'node --test --experimental-test-coverage --test-coverage-include=.github/scripts/controller-quota-replay.mjs --test-coverage-lines=90 --test-coverage-branches=80 --test-coverage-functions=80 .github/scripts/controller-quota-replay.test.mjs',
    'node --test --experimental-test-coverage --test-coverage-include=.github/scripts/vercel-build-queue.mjs --test-coverage-lines=95 --test-coverage-branches=85 --test-coverage-functions=100 .github/scripts/vercel-build-queue.test.mjs',
    'node --test --experimental-test-coverage --test-coverage-include=.github/scripts/staging-release-source.mjs --test-coverage-lines=100 --test-coverage-branches=95 --test-coverage-functions=100 .github/scripts/staging-release-source.test.mjs .github/scripts/staging-release-source-superseded.test.mjs .github/scripts/staging-golden-path-terminal.test.mjs',
    'node --test --experimental-test-coverage --test-coverage-include=.github/scripts/production-superseded-catchup.mjs --test-coverage-include=.github/scripts/production-lag-guard.mjs --test-coverage-lines=90 --test-coverage-branches=80 --test-coverage-functions=90 .github/scripts/production-superseded-catchup.test.mjs .github/scripts/production-lag-guard.test.mjs',
    'node --test --experimental-test-coverage --test-coverage-include=.github/scripts/staging-supersession-policy.mjs --test-coverage-lines=95 --test-coverage-branches=80 --test-coverage-functions=90 .github/scripts/staging-supersession-policy.test.mjs',
    DELIVERY_CONTROLLER_COVERAGE_COMMAND,
    OFFLINE_FAILURE_COVERAGE_COMMAND,
    'node --test --experimental-test-coverage --test-coverage-include=scripts/security/deepsec-policy.mjs --test-coverage-include=scripts/security/deepsec-loop.mjs --test-coverage-lines=95 --test-coverage-branches=85 --test-coverage-functions=95 scripts/security/deepsec-policy.test.mjs scripts/security/deepsec-loop.test.mjs',
    'node --test --experimental-test-coverage --test-coverage-include=scripts/security/deepsec-subscription.mjs --test-coverage-lines=95 --test-coverage-branches=85 --test-coverage-functions=95 scripts/security/deepsec-subscription.test.mjs',
    'node --test --experimental-test-coverage --test-coverage-include=scripts/promotion-loss-metrics.mjs --test-coverage-lines=95 --test-coverage-branches=85 --test-coverage-functions=95 scripts/promotion-loss-metrics.test.mjs',
    'pnpm invariants:check',
    "node --experimental-test-coverage --test --test-coverage-include='scripts/verification/*.mjs' --test-coverage-exclude='scripts/verification/*.test.mjs' --test-coverage-lines=100 --test-coverage-functions=100 --test-coverage-branches=98 scripts/verification/*.test.mjs",
    'pnpm ci:harness:check',
    'pnpm ci:incident-contract:validate',
    'node --test scripts/ci-release-trigger-contract.test.mjs .github/scripts/analyze-test-flakiness.test.js .github/scripts/flakiness-retry-evidence.test.js',
    'node --test .github/scripts/collect-quarantine-evidence.test.mjs',
    'node --test scripts/file-quarantine-clusters.test.mjs scripts/propose-quarantine-ledger.test.mjs',
    'node --test .github/scripts/marketing-dom-workflow.test.mjs .github/scripts/pr-visual-run-pair.test.mjs .github/scripts/rendered-ui-comment.test.mjs .github/scripts/pr-visual-router-coverage.test.mjs',
    'node --test .github/scripts/update-quarantine.test.js scripts/linear-team-drift.test.mjs scripts/lib/__tests__/flake-ledger.test.mjs scripts/lib/__tests__/guard-test-network-guard.test.mjs scripts/propose-flip-quarantine.test.mjs scripts/lib/__tests__/merge-group-flake-classify.test.mjs scripts/lib/__tests__/flake-ledger-merge-group.test.mjs',
    // Orphan sweep: script contracts no other CI command ran.
    SCRIPT_CONTRACT_NODE_COMMAND,
    SCRIPT_CONTRACT_VITEST_COMMAND,
    VALIDATION_LIFECYCLE_COVERAGE_COMMAND,
    MESH_HOST_ACK_COVERAGE_COMMAND,
    MESH_NATIVE_TERMINAL_COVERAGE_COMMAND,
    MESH_RUNTIME_BUNDLE_COVERAGE_COMMAND,
    MESH_CURRENT_WIRE_COVERAGE_COMMAND,
    'pnpm ci:control:test',
    'pnpm exec vitest --config scripts/vitest.config.mts run lib/__tests__/pr-visual-review.test.mjs lib/__tests__/pr-visual-first-party-status.test.mjs lib/__tests__/pr-visual-capture-surfaces.test.mjs lib/__tests__/pr-visual-capture-takes.test.mjs lib/__tests__/pr-visual-route-step.test.mjs lib/__tests__/pr-visual-pay-capture-surfaces.test.mjs lib/__tests__/pr-visual-work-ia-capture.test.mjs lib/__tests__/pr-visual-capture-surfaces-release-email.test.mjs lib/__tests__/pr-visual-social-icons.test.mjs lib/__tests__/pr-visual-capture-path.test.mjs lib/__tests__/pr-visual-app-fixture-routing.test.mjs lib/__tests__/pr-visual-founder-funnel-captures.test.mjs lib/__tests__/pr-visual-home-survey-capture-routing.test.mjs lib/__tests__/pr-visual-capture-app-fixtures.test.mjs lib/__tests__/pr-visual-capture-library-share.test.mjs lib/__tests__/pr-visual-capture-deadline.test.mjs lib/__tests__/pr-visual-capture-page-errors.test.mjs lib/__tests__/pr-visual-capture-not-found.test.mjs lib/__tests__/pr-visual-capture-root-chrome.test.mjs lib/__tests__/pr-visual-product-shots-routing.test.mjs lib/__tests__/pr-visual-demo-releases-routing.test.mjs lib/__tests__/pr-visual-account-capture-routing.test.mjs lib/__tests__/pr-visual-pricing-capture-routing.test.mjs --maxWorkers=1 --coverage --coverage.allowExternal --coverage.include="$PWD/.github/scripts/pr-visual-evidence-gate.mjs" --coverage.reportsDirectory="${RUNNER_TEMP:-/tmp}/jovie-pr-visual-policy-coverage"',
    // merge-group-workflow-contract runs in ci:control:test's Vitest run.
    RELEASE_LINEAGE_CONTRACT_COMMAND,
    "pnpm --filter @jovie/web exec vitest run --config=vitest.config.mts tests/unit/ci/production-marker-state.test.ts --coverage --coverage.include='**/production-marker-state.mjs' --coverage.allowExternal=true --coverage.thresholds.lines=82 --coverage.thresholds.branches=79 --coverage.thresholds.functions=97",
    'node --test --experimental-test-coverage --test-coverage-include=scripts/backlog-orchestrator/linear-client.mjs --test-coverage-lines=73 --test-coverage-branches=83 --test-coverage-functions=66 scripts/backlog-orchestrator/__tests__/linear-client.transport.test.mjs scripts/backlog-orchestrator/__tests__/linear-pagination.test.mjs',
    'pnpm ci:branching-guard:validate',
    'pnpm ci:merge-queue:check',
    "node --experimental-test-coverage --test --test-concurrency=2 --test-coverage-include='scripts/lib/source-admission-policy.mjs' --test-coverage-include='scripts/source-admission-check.mjs' --test-coverage-lines=98 scripts/lib/__tests__/source-admission-policy.test.mjs scripts/lib/__tests__/source-admission-policy-disk.test.mjs scripts/lib/__tests__/source-admission-policy-disk-merge.test.mjs scripts/lib/__tests__/source-admission-policy-ui.test.mjs scripts/lib/__tests__/source-admission-check.test.mjs scripts/lib/__tests__/writer-owned-pr-promote.test.mjs",
    'pnpm ci:typecheck-gate-guard',
    'pnpm doc:freshness:check',
    'node .github/scripts/quarantine-ledger.mjs validate',
    'python3 .github/scripts/test-security-suppression-audit.py',
    'COVERAGE_FILE="${RUNNER_TEMP:-/tmp}/jovie-closure-health.coverage" python3 -m coverage run --branch scripts/fleet-gate/tests/closure-health.test.py && COVERAGE_FILE="${RUNNER_TEMP:-/tmp}/jovie-closure-health.coverage" python3 -m coverage report --include="*/scripts/fleet-gate/closure_health.py" --show-missing --precision=2 --fail-under=85',
    'COVERAGE_FILE="${RUNNER_TEMP:-/tmp}/jovie-gem-priority-gate.coverage" python3 -m coverage run --branch scripts/fleet-gate/tests/gem-priority-gate.test.py && python3 scripts/fleet-gate/tests/observe-main-pagination.test.py && COVERAGE_FILE="${RUNNER_TEMP:-/tmp}/jovie-gem-priority-gate.coverage" python3 -m coverage report --include="*/scripts/fleet-gate/gem-priority-gate.py" --show-missing --precision=2 --fail-under=84',
    'COVERAGE_FILE="${RUNNER_TEMP:-/tmp}/jovie-fleet-admission.coverage" python3 -m coverage run --branch scripts/fleet-gate/tests/test_fleet_admission_receipt.py && COVERAGE_FILE="${RUNNER_TEMP:-/tmp}/jovie-fleet-admission.coverage" python3 -m coverage report --include="*/scripts/fleet-gate/fleet_admission_receipt.py" --show-missing --precision=2 --fail-under=74',
    'node --test --experimental-test-coverage --test-coverage-include=scripts/backlog-orchestrator/shipping-lead-gate.mjs --test-coverage-lines=95 --test-coverage-branches=80 --test-coverage-functions=95 scripts/backlog-orchestrator/__tests__/shipping-lead-gate.test.mjs',
    'node --test --experimental-test-coverage --test-coverage-include=scripts/backlog-orchestrator/summer-shipping-lead-contract.mjs --test-coverage-lines=95 --test-coverage-branches=80 --test-coverage-functions=95 scripts/backlog-orchestrator/__tests__/summer-shipping-lead-contract.test.mjs',
    'python3 scripts/fleet-gate/tests/test_evaluate_fleet_gate.py',
    'python3 scripts/fleet-gate/tests/test_receipt_writer.py',
    'node --test scripts/backlog-orchestrator/__tests__/pre-lease-gates.test.mjs',
    'node --test scripts/backlog-orchestrator/__tests__/gate-next-hold.test.mjs',
    'node --test scripts/backlog-orchestrator/__tests__/ownership-inventory.test.mjs',
    'node --test --experimental-test-coverage --test-coverage-include=scripts/lib/publish-coverage-report.mjs --test-coverage-lines=95 --test-coverage-branches=85 --test-coverage-functions=95 scripts/publish-coverage-report.test.mjs',
    ...STRUCTURAL_PYTHON_REGRESSION_COMMANDS,
    // actionlint runs as a dedicated workflow step before this script (.github/scripts/run-actionlint.sh).
  ];
  const webParts = [
    // JOV-6104: measured marketing contracts must run for registry-only edits.
    MARKETING_CERTIFICATION_COMMAND,
    'pnpm next:proxy-guard',
    'pnpm tailwind:check',
    'pnpm --filter=@jovie/web run lint:no-native-dialogs',
    'pnpm --filter=@jovie/web run lint:seo',
    'pnpm --filter=@jovie/web run lint:contrast-ratchet',
    'pnpm design:shared-ui-visual-arbitrary:check',
    // JOV-INV-036: no new raw global-layer z-index values in web source.
    'pnpm design:overlay-layers:check',
    // JOV-INV-046: no new dead-end copy, no-op handlers, or unresolved hrefs.
    'pnpm design:no-dead-ends:check',
    // JOV-6103: execute the certification kernel and its negative-path tests.
    // A missing selector or dependency must fail, never count as proof.
    CERTIFICATION_KERNEL_COMMAND,
    // JOV-7199: replay Tim's accepted and founder-rejected mobile viewport cases.
    'pnpm --filter @jovie/web exec vitest run --config=vitest.config.mts tests/unit/chat/mobile-chat-certification.test.ts',
    // Revision-bound acquisition decisions and unchanged marketing CAS behavior.
    ACQUISITION_CERTIFICATION_COMMAND,
    // JOV-4421: hard ship gate — tests + matching stories for shippable UI.
    'pnpm exec vitest --root scripts --config vitest.config.mts run lib/__tests__/component-ship-gate.test.mjs lib/__tests__/component-certificate-gate.test.mjs lib/__tests__/component-cert-screens.test.mjs lib/__tests__/forced-caps.test.mjs lib/__tests__/component-certificate-companions.test.mjs lib/__tests__/component-evidence.test.mjs lib/__tests__/component-render-inputs.test.mjs lib/__tests__/component-render-receipts.test.mjs lib/__tests__/component-render-closure.test.mjs lib/__tests__/component-story-evidence.test.mjs lib/__tests__/component-story-shard-cap.test.mjs lib/__tests__/component-certificate-mutation.test.mjs lib/__tests__/mutation-sweep-root.test.mjs lib/__tests__/component-benchmark-review.test.mjs',
    // JOV-5454: live Storybook certification evaluator + lifecycle.
    'pnpm exec vitest --root scripts --config vitest.config.mts run lib/__tests__/component-live-storybook-certification.test.mjs lib/__tests__/component-story-workers.test.mjs lib/__tests__/component-story-inventory.test.mjs',
    'pnpm component-ship-gate',
    'pnpm screen-registration-gate',
    'pnpm exec vitest --root scripts --config vitest.config.mts run lib/__tests__/design-exception-registry.test.mjs --coverage --coverage.include=design-exception-registry.mjs --coverage.thresholds.lines=75 --coverage.thresholds.branches=70 --coverage.thresholds.functions=60',
    'pnpm --filter @jovie/web exec vitest run --config=vitest.config.mts tests/unit/design-system/spacing-scale-ratchet.test.ts tests/unit/design-system/concentric-radius-contract.test.ts tests/unit/design-system/native-spacing-scale-ratchet.test.ts tests/unit/app/workspace-page-seam-contract.test.ts --coverage --coverage.include=scripts/optical-grid-scanners.ts --coverage.thresholds.lines=90 --coverage.thresholds.branches=85 --coverage.thresholds.functions=90',
    // Blocking UI invariants (Tim lock 2026-08-30, extended 2026-09-03 by
    // JOV-5951, gbrain ops/reviewed-invariants/blocking-ui-invariants-v1),
    // governed by certify-only-working-v1: unproven is hidden, not green.
    // Target Vitest directly so the screen contracts always execute and fail
    // closed when a file is missing or resolves to zero tests (visual ENOENT
    // is FAIL, not advisory).
    'pnpm --filter @jovie/web exec vitest run --config=vitest.config.mts tests/unit/design-system/one-primary-action-per-screen-v1.test.ts tests/unit/design-system/editorial-card-max-v1.test.ts tests/unit/design-system/mac-header-two-lines-v1.test.ts tests/unit/design-system/column-heading-line-clamp-1-v1.test.ts tests/unit/design-system/single-column-one-width-v1.test.ts tests/unit/design-system/one-chrome-layer-v1.test.ts tests/unit/design-system/one-notification-v1.test.ts tests/unit/design-system/one-modal-layer-v1.test.ts',
    'pnpm --filter @jovie/web run test:reliability-detectors',
    // Merge-group-only unit guards run in their own web lane (merge-group-guards).
  ];
  const macParts = [
    DESKTOP_INSTALLED_IDENTITY_COVERAGE_COMMAND,
    DESKTOP_RELEASE_COVERAGE_COMMAND,
  ];
  // Script contracts run with the operations lane, but they also read web and
  // docs sources. Without operations, run the ones whose derived imports/reads
  // the diff touches (#20922 reddened main through rubric.test.mjs).
  // Dynamic repo-wide reads escape dependency selection (JOV-16231). Run
  // full lists on landing and its merged PR shards. Nested contract tests
  // inherit ONLY_STRUCTURAL but the outer runner consumes the shard spec.
  const shardSpec = process.env.CI_FAST_STRUCTURAL_SHARD;
  const fullScriptContracts =
    event === 'push' ||
    event === 'merge_group' ||
    (event === 'pull_request' &&
      process.env.CI_FAST_ONLY_STRUCTURAL === 'true' &&
      Boolean(shardSpec));
  const dependentScriptTests =
    selected.has('operations') || !changed?.length
      ? []
      : fullScriptContracts
        ? SCRIPT_CONTRACT_NODE_TESTS
        : testsAffectedBy(SCRIPT_CONTRACT_NODE_TESTS, changed, REPO_ROOT);
  const allParts = [
    ...(selected.has('operations') || selected.has('web')
      ? [
          webCiContractTestsCommand(undefined, [DEPLOY_WORKFLOW_CI_TEST]),
          STRUCTURAL_RUNNER_COVERAGE_COMMAND,
          'pnpm --filter @jovie/web exec node scripts/test-truth-guard.mjs',
          'pnpm --dir apps/web exec vitest run --config vitest.config.fast.mts app/api/internal/ovie/summer-bottleneck/route.test.ts --coverage --coverage.include=app/api/internal/ovie/summer-bottleneck/route.ts --coverage.include=lib/ovie/summer-admissions.ts --coverage.include=lib/ovie/summer-ci-audit.ts',
          'pnpm exec vitest --config scripts/vitest.config.mts run lib/__tests__/provider-attempt-receipt.test.mjs --coverage --coverage.allowExternal --coverage.include="$PWD/packages/agent-transport-contracts/provider-attempt-receipt.ts" --coverage.thresholds.lines=95 --coverage.thresholds.statements=95 --coverage.thresholds.functions=100 --coverage.thresholds.branches=90 --coverage.reportsDirectory="${RUNNER_TEMP:-/tmp}/jovie-provider-attempt-receipt-coverage"',
          'pnpm exec vitest --config scripts/vitest.config.mts run lib/__tests__/provider-incident-contract.test.mjs --coverage --coverage.allowExternal --coverage.include="$PWD/packages/agent-transport-contracts/provider-incident.ts" --coverage.thresholds.lines=95 --coverage.thresholds.statements=95 --coverage.thresholds.functions=100 --coverage.thresholds.branches=90 --coverage.reportsDirectory="${RUNNER_TEMP:-/tmp}/jovie-provider-incident-contract-coverage"',
          'pnpm exec vitest --config scripts/vitest.config.mts run lib/__tests__/symphony-health-contract.test.mjs --coverage --coverage.allowExternal --coverage.include="$PWD/packages/agent-transport-contracts/symphony-outage.ts" --coverage.thresholds.lines=100 --coverage.thresholds.statements=100 --coverage.thresholds.functions=100 --coverage.thresholds.branches=90 --coverage.reportsDirectory="${RUNNER_TEMP:-/tmp}/jovie-symphony-health-contract-coverage"',
          // Run the deploy contract by name for operations-only changes too:
          // .github/scripts and workflow diffs select only the operations lane,
          // and the directory run above skips it while it sits in the
          // quarantine ledger (#18339 landed a red deploy contract that way).
          // Targeting Vitest directly also fails closed when the file cannot
          // be resolved or contains no tests.
          `pnpm --filter @jovie/web exec vitest run --config=vitest.config.ci-contracts.mts ${DEPLOY_WORKFLOW_CI_TEST}`,
          ...(selectPlaywrightReceipt(event, selected, changed)
            ? [
                `pnpm --filter @jovie/web exec vitest run --config=vitest.config.ci-contracts.mts ${PLAYWRIGHT_RECEIPT_CI_TEST}`,
              ]
            : []),
        ]
      : []),
    ...invariantParts,
    ...scriptContractNodeArgs(dependentScriptTests).map(
      args => `node ${args.join(' ')}`
    ),
    // The vitest half of the script contracts (workspace-scripts project:
    // wall-clock ratchet, copy inventory, ...) is otherwise operations-only.
    // Reuse the same command operations runs; operations still runs it once.
    ...(fullScriptContracts && !selected.has('operations')
      ? [SCRIPT_CONTRACT_VITEST_COMMAND]
      : []),
    ...(selected.has('operations') ? operationsParts : []),
    ...(selected.has('web') ? webParts : []),
    ...(selected.has('mac') ? macParts : []),
  ];
  // ci-fast (structural python) runs `only` its parts; remaining skips them.
  // ci-fast (structural web) does the same for the web product lane plus
  // every @jovie/web Vitest run (~200s of remaining's ~445s CPU-bound sum);
  // those share apps/web coverage locks, so they stay together in one job.
  // Consume the split modes so nested contract suites (which rebuild this
  // list) don't inherit them and see a filtered pool.
  const mode = process.env.CI_FAST_STRUCTURAL_PYTEST;
  delete process.env.CI_FAST_STRUCTURAL_PYTEST;
  const webMode = process.env.CI_FAST_STRUCTURAL_WEB;
  delete process.env.CI_FAST_STRUCTURAL_WEB;
  const lanesMode = process.env.CI_FAST_STRUCTURAL_LANES;
  delete process.env.CI_FAST_STRUCTURAL_LANES;
  // Same for the fail-fast status file: the runner's own contract suite runs
  // runStructural and must not abort on this job's cheap-lane status.
  const abortStatusFile = process.env.CI_FAST_STRUCTURAL_ABORT_STATUS_FILE;
  delete process.env.CI_FAST_STRUCTURAL_ABORT_STATUS_FILE;
  const webJobParts = new Set([
    ...webParts,
    ...allParts.filter(part =>
      STRUCTURAL_WEB_JOB_PREFIXES.some(prefix => part.startsWith(prefix))
    ),
  ]);
  if (
    lanesMode &&
    lanesMode !== 'skip' &&
    lanesMode !== 'only' &&
    !(
      lanesMode.startsWith('only:') &&
      LANES_COVERAGE_GROUP_COMMANDS[lanesMode.slice('only:'.length)]
    )
  ) {
    throw new Error(
      `CI_FAST_STRUCTURAL_LANES must be skip, only, or only:<${Object.keys(LANES_COVERAGE_GROUP_COMMANDS).join('|')}>; got ${JSON.stringify(lanesMode)}`
    );
  }
  // The lanes coverage family: the legacy whole-suite command (local runs and
  // a plain "only") plus one command per matrix leg. An unknown family member
  // can never survive a mode it was not built for.
  const lanesFamily = new Set([
    LANES_COVERAGE_COMMAND,
    ...Object.values(LANES_COVERAGE_GROUP_COMMANDS),
  ]);
  const lanesModeKeeps = part => {
    if (!lanesFamily.has(part)) {
      return lanesMode !== 'only' && !lanesMode?.startsWith('only:');
    }
    if (lanesMode === 'skip') return false;
    // Group modes keep the whole-suite command's slot; it is swapped for the
    // leg's command after the filter so ordering and locks follow the legacy
    // position. Plain "only"/unset keep the legacy combined command.
    return part === LANES_COVERAGE_COMMAND;
  };
  const selectedParts = allParts.filter(
    part =>
      mode !== (STRUCTURAL_PYTHON_JOB_PARTS.has(part) ? 'skip' : 'only') &&
      webMode !== (webJobParts.has(part) ? 'skip' : 'only') &&
      lanesModeKeeps(part)
  );
  const lanesGroupParts = lanesMode?.startsWith('only:')
    ? selectedParts.map(part =>
        part === LANES_COVERAGE_COMMAND
          ? LANES_COVERAGE_GROUP_COMMANDS[lanesMode.slice('only:'.length)]
          : part
      )
    : selectedParts;
  // ci-fast (structural core) matrix legs each run one deterministic shard of
  // the pool; the union of shards is exactly the unsharded pool (pinned by
  // the runner's contract suite). Consumed like the split modes so a nested
  // contract run never inherits the filter.
  delete process.env.CI_FAST_STRUCTURAL_SHARD;
  const parts = shardSpec
    ? selectStructuralShard(lanesGroupParts, shardSpec)
    : lanesGroupParts;
  if (parts.length === 0) {
    return {
      code: 0,
      output: 'No structural product lane selected\n',
      skipped: true,
    };
  }

  const concurrency =
    opts.concurrency ??
    structuralConcurrency(process.env.CI_FAST_STRUCTURAL_CONCURRENCY);
  const startedAt = Date.now();
  const results = await runCommandPool(parts, {
    execute,
    concurrency,
    locks: parts.map(structuralLocks),
    stop: opts.stop ?? (() => earlierLaneFailed(abortStatusFile)),
    // Serial runs gain nothing from reordering; keep strict list order there.
    first:
      concurrency > 1
        ? parts.flatMap((command, index) =>
            STRUCTURAL_LONG_POLES.some(pole => command.includes(pole))
              ? [index]
              : []
          )
        : [],
  });
  const wallMs = Date.now() - startedAt;
  const timings = results.flatMap((result, index) =>
    result ? [{ index, command: parts[index], ...result }] : []
  );
  // Keep every selected index, including holes left by fail-fast or stop. Only
  // digests cross into the artifact; command arguments and output stay in logs.
  const catalog = parts.map((command, index) => ({
    index,
    id: createHash('sha256').update(command).digest('hex'),
  }));
  const commandReceipt = {
    catalogId: createHash('sha256')
      .update(JSON.stringify(catalog))
      .digest('hex'),
    wallMs,
    rows: catalog.map(({ index, id }) => {
      const result = results[index];
      return {
        index,
        recipe: id,
        ...(result
          ? {
              status: 'completed',
              durationMs: result.durationMs,
              exit: result.code,
            }
          : { status: 'unstarted' }),
      };
    }),
  };
  // First failure in list order, not completion order.
  const failedIndex = results.findIndex(result => result && result.code !== 0);
  if (failedIndex !== -1) {
    const { code, output } = results[failedIndex];
    return {
      code,
      output: structuralFailureExcerpt(
        parts[failedIndex],
        output,
        failedIndex,
        parts.length,
        code
      ),
      timings,
      wallMs,
      commandReceipt,
    };
  }
  // findIndex, not some(): unstarted commands are holes in the results array.
  if (results.findIndex(result => result === undefined) !== -1) {
    return {
      code: 0,
      output:
        'skipped: earlier lane failed (fail-fast; background ci-fast lanes exited non-zero)\n',
      skipped: true,
      timings,
      wallMs,
      commandReceipt,
    };
  }
  // Deterministic list order regardless of completion order.
  const combined = results.map(result => result.output).join('');
  return { code: 0, output: combined, timings, wallMs, commandReceipt };
}
/** @param {number} ms */
export function formatLaneDuration(ms) {
  return `${(Math.max(0, ms) / 1000).toFixed(1)}s`;
}

function writeSummary(results, groupId, timingTables = []) {
  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (!summaryPath) return;

  const lines = [
    `### ci-fast lanes (${groupId || 'all'})`,
    '',
    '| Lane | Status | Duration | Next local command |',
    '| --- | --- | --- | --- |',
  ];
  for (const r of results) {
    const status = r.failureKind ? 'infrastructure failure' : r.status;
    const action = r.failureKind
      ? 'Re-run the job'
      : `\`${r.nextLocalCommand}\``;
    lines.push(
      `| ${r.name} | **${status}** | ${formatLaneDuration(r.durationMs)} | ${action} |`
    );
  }
  lines.push('');
  const failed = results.filter(r => r.status === 'failure');
  if (failed.length > 0) {
    lines.push('#### Failing lanes');
    for (const r of failed) {
      lines.push('');
      lines.push(`##### ${r.name}`);
      lines.push('');
      lines.push('```');
      lines.push(r.logExcerpt || '(no output)');
      lines.push('```');
    }
  }
  for (const table of timingTables) lines.push('', table);
  lines.push('');
  appendFileSync(summaryPath, `${lines.join('\n')}\n`);
}

/**
 * Always materialize CI_FAST_LANES_OUT so the workflow upload step never sees
 * a missing artifact path (JOV-4446: "No files were found ... ci-fast-lanes.json").
 * @param {LaneResult[]} results
 * @param {string | undefined} laneGroup
 * @param {string | undefined} setupError
 */
function writeLaneResults(results, laneGroup, setupError) {
  const { eventName, sha, runId, runAttempt } = readCiContext(process.env);
  const outPath =
    process.env.CI_FAST_LANES_OUT || resolve(REPO_ROOT, 'ci-fast-lanes.json');
  writeFileSync(
    outPath,
    JSON.stringify(
      {
        schemaVersion: 2,
        job: 'ci-fast',
        group: laneGroup || 'all',
        execution: {
          runId: runId ?? null,
          runAttempt: runAttempt ?? null,
          sha: sha ?? null,
          eventName: eventName || null,
          jobId: process.env.GITHUB_JOB || null,
        },
        lanes: results,
        setupError: setupError || null,
        generatedAt: new Date().toISOString(),
      },
      null,
      2
    )
  );
  console.log(`[ci-fast] wrote lane results → ${outPath}`);
  return outPath;
}

/** Lanes worth skipping after an earlier failure; every other lane is cheap. */
export const FAIL_FAST_SKIPPABLE_LANES = Object.freeze(new Set(['structural']));

function failFastEnabled() {
  return process.env.CI_FAST_FAIL_FAST !== 'false';
}
async function main() {
  const laneGroup = process.env.CI_FAST_LANE_GROUP;
  /** @type {LaneResult[]} */
  const results = [];
  /** @type {string[]} */
  const timingTables = [];
  /** @type {string | undefined} */
  let setupError;
  const failFast = failFastEnabled();

  try {
    const selection = resolveCiFastLaneSelection();
    let selectedLanes = selectLanes(laneGroup).filter(
      lane => !parseSkipLaneIds(process.env.CI_FAST_SKIP_LANE_IDS).has(lane.id)
    );
    if (process.env.CI_FAST_ONLY_STRUCTURAL === 'true') {
      selectedLanes = selectedLanes.filter(lane => lane.id === 'structural');
    }
    selectedLanes = selectCiFastLaneShard(selectedLanes, selection.shard);

    const started = new Map();
    laneNote(selectedLanes, LANE_GROUPS.typecheck);
    if (shouldOverlapTypecheckLanes()) {
      for (const lane of selectedLanes.filter(l =>
        LANE_GROUPS.typecheck.includes(l.id)
      )) {
        const run = Promise.resolve().then(() => lane.run());
        run.catch(() => {});
        started.set(lane.id, [Date.now(), run]);
      }
    }
    let failedFast = false;
    for (const lane of selectedLanes) {
      console.log(`\n======== lane: ${lane.id} ========`);
      const [laneStartedAt, run] = started.get(lane.id) ?? [Date.now()];
      if (failedFast && FAIL_FAST_SKIPPABLE_LANES.has(lane.id)) {
        const logExcerpt = 'skipped: earlier lane failed (fail-fast)';
        const durationMs = Math.max(0, Date.now() - laneStartedAt);
        console.log(
          `[ci-fast] ${lane.id}: skipped (${formatLaneDuration(durationMs)})`
        );
        console.log(logExcerpt);
        results.push({
          id: lane.id,
          name: lane.name,
          nextLocalCommand: lane.nextLocalCommand,
          status: 'skipped',
          logExcerpt,
          durationMs,
          ...(lane.id === 'structural'
            ? {
                structuralCommands: {
                  state: 'not-run',
                  catalogId: null,
                  rows: [],
                },
              }
            : {}),
        });
        continue;
      }

      let outcome;
      try {
        outcome = await (run ?? lane.run());
      } catch (error) {
        const message =
          error instanceof Error ? error.stack || error.message : String(error);
        outcome = { code: 1, output: message };
      }

      const skipped = Boolean(outcome.skipped);
      const status = skipped
        ? 'skipped'
        : outcome.code === 0
          ? 'success'
          : 'failure';
      const logExcerpt =
        status === 'failure'
          ? laneFailureExcerpt(lane.id, outcome.output)
          : excerpt(outcome.output.replace(/^ci-peak-kb=\d+\r?$/gm, ''));

      const exitCode = outcome.code;
      const kills = detectRunnerKillsInLanes({
        lanes: [{ id: lane.id, status, exitCode, logExcerpt }],
      });
      const infrastructureFailure =
        !kills.length &&
        status === 'failure' &&
        isLaneInfrastructureFailure(lane.id, outcome.output);
      if (status === 'failure') {
        if (kills.length) annotateRunnerKillFailures(kills);
        else annotateLaneFailure(lane, logExcerpt, infrastructureFailure);
        if (failFast) failedFast = true;
      }

      // Per-lane wall time: the job log is the only place the background
      // lanes' timings surface without downloading the results artifact.
      const durationMs = Math.max(0, Date.now() - laneStartedAt);
      console.log(
        `[ci-fast] ${lane.id}: ${infrastructureFailure ? 'infrastructure failure' : status} (${formatLaneDuration(durationMs)})`
      );
      if (lane.id === 'structural' && status === 'success') {
        // Keep exact suite/coverage receipts available in GitHub's job log.
        console.log(outcome.output);
      } else if (logExcerpt && status !== 'success') {
        console.log(logExcerpt);
      }
      const timingTable = formatStructuralTimings(
        outcome.timings,
        outcome.wallMs
      );
      if (timingTable) {
        console.log(`\n${timingTable}`);
        timingTables.push(timingTable);
      }

      results.push({
        id: lane.id,
        name: lane.name,
        nextLocalCommand: lane.nextLocalCommand,
        status,
        logExcerpt,
        durationMs,
        exitCode,
        ...captureTypecheck(lane.id, outcome.output),
        ...(kills.length ? { failureKind: 'runner-kill' } : {}),
        ...(infrastructureFailure ? { failureKind: 'infrastructure' } : {}),
        ...(lane.id === 'structural'
          ? {
              structuralCommands: outcome.commandReceipt ?? {
                state: skipped ? 'not-run' : 'missing',
                catalogId: null,
                rows: [],
              },
            }
          : {}),
      });
    }
    await countTypecheckWork(results);
    if (process.env.GITHUB_ACTIONS === 'true') {
      await timeSlowPackagesAlone(results, command =>
        shellAsync(command, typecheckEnvironment())
      );
    }
  } catch (error) {
    setupError =
      error instanceof Error ? error.stack || error.message : String(error);
    console.error(`[ci-fast] setup failed: ${setupError}`);
  }

  writeSummary(results, laneGroup, timingTables);
  writeLaneResults(results, laneGroup, setupError);
  if (setupError) process.exit(1);
  const failed = results.filter(r => r.status === 'failure');
  if (failed.length > 0) {
    console.error(
      `[ci-fast] ${failed.length} lane(s) failed: ${failed.map(f => f.id).join(', ')}`
    );
    process.exit(
      failed.every(lane => lane.failureKind === 'infrastructure') ? 75 : 1
    );
  }
  console.log('[ci-fast] all lanes passed');
  process.exitCode = 0;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))
) {
  if (process.argv[2] === '--run-source-guard-pool') {
    process.exitCode = await runSourceGuardPoolCli(process.argv[3]);
  } else {
    await main();
  }
}

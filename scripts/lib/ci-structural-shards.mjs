/**
 * ci-fast (structural lanes) runs as four matrix legs on separate runners
 * (Wave 2): each leg runs a pair of pytest shards into
 * jovie-lanes-<group>.coverage; the lanes-coverage report job merges all four
 * and enforces the unchanged per-module floors on the full suite.
 */
export const LANES_COVERAGE_GROUP_SHARDS = Object.freeze({
  a: Object.freeze(['a1', 'e']),
  b: Object.freeze(['b1', 'f']),
  c: Object.freeze(['c1', 'g']),
  d: Object.freeze(['d1', 'h']),
});
export const lanesCoverageGroupCommands = (allShards, run, wrap) =>
  Object.freeze(
    Object.fromEntries(
      Object.entries(LANES_COVERAGE_GROUP_SHARDS).map(([group, ids]) => {
        const shards = ids.map(id => {
          const shard = allShards.find(entry => entry.id === id);
          if (!shard) {
            throw new Error(`unknown lanes coverage shard ${id}`);
          }
          return shard;
        });
        return [group, wrap(run(shards, `jovie-lanes-${group}`))];
      })
    )
  );

/**
 * The lanes-coverage evidence gate shared by the lanes matrix legs and the
 * report job: the runner's own receipt decides. 'success' means the leg's
 * suite executed (its combined data file is required); 'skipped' means the
 * head selected no operations pool, so the suite was legitimately not
 * applicable; anything else (failure, a missing structural lane) fails
 * closed. Exported for tests; the workflow calls it through
 * `node --input-type=module --eval` so the gate is the runner's own outcome,
 * never a recomputed selection that could drift from what actually ran.
 * @param {{lanes?: Array<{id?: string, status?: string}>}} receipt
 */
export function lanesReceiptRanSuite(receipt) {
  const structural = (receipt?.lanes ?? []).find(
    lane => lane.id === 'structural'
  );
  if (!structural) {
    throw new Error('lanes receipt is missing the structural lane');
  }
  if (structural.status === 'success') return true;
  if (structural.status === 'skipped') return false;
  throw new Error(
    `lanes coverage data missing but the structural lane reported ${structural.status}`
  );
}

/**
 * One coverage-floor authority for both the full-suite command and hosted
 * combined report. Keep it in the existing script dependency closure so
 * trusted archives and sparse checkouts need no extra runtime data file.
 */
export const LANES_COVERAGE_FLOORS = Object.freeze(
  [
    {
      include: '*/scripts/lanes/backlog_admission.py',
      floor: 90,
    },
    {
      include: '*/scripts/lanes/priority_admission.py',
      floor: 80,
    },
    {
      include: '*/scripts/lanes/backlog_writer_guard.py',
      floor: 90,
    },
    {
      include: '*/scripts/lanes/board_intake.py',
      floor: 85,
    },
    {
      include: '*/scripts/lanes/hud.py',
      floor: 80,
    },
    {
      include: '*/scripts/lanes/capacity_limit.py',
      floor: 90,
    },
    {
      include: '*/scripts/lanes/qualification_guard.py',
      floor: 85,
    },
    {
      include:
        '*/scripts/lanes/lane_runner.py,*/scripts/lanes/process_ownership.py,*/scripts/lanes/pr_events.py,*/scripts/lanes/reason_lane.py,*/scripts/lanes/reason_dispatch.py,*/scripts/lanes/reason_publication.py,*/scripts/lanes/gbrain_catalog.py,*/scripts/lanes/design_gate.py,*/scripts/lanes/doctor.py,*/scripts/lanes/public_feed.py,*/scripts/lanes/disk_guard.py,*/scripts/lanes/continuity_clock.py',
      floor: 85,
    },
    {
      include: '*/scripts/hyperagent/*.py',
      floor: 90,
    },
    {
      include: '*/scripts/lanes/hyperagent_lane.py',
      floor: 95,
    },
    {
      include: '*/scripts/lanes/devin_free_policy.py',
      floor: 85,
    },
    {
      include: '*/scripts/lanes/claude_lane.py',
      floor: 95,
    },
    {
      include: '*/scripts/lanes/codex_lane.py',
      floor: 85,
    },
    {
      include: '*/scripts/lanes/cloud_lane*.py',
      floor: 90,
    },
    {
      include: '*/scripts/lanes/worktree_sweep.py',
      floor: 85,
    },
    {
      include: '*/scripts/lanes/service_census.py',
      floor: 85,
    },
    {
      include: '*/scripts/lanes/epics.py',
      floor: 90,
    },
    {
      include: '*/scripts/lanes/execution_attempt.py',
      floor: 85,
    },
    {
      include: '*/scripts/lanes/merge_evidence.py',
      floor: 85,
    },
    {
      include: '*/scripts/lanes/worktree_pool.py',
      floor: 85,
    },
    {
      include: '*/scripts/lanes/dependency_diff.py',
      floor: 95,
    },
    {
      include: '*/scripts/lanes/remediation.py',
      floor: 85,
    },
    {
      include: '*/scripts/lanes/model_radar.py',
      floor: 90,
    },
    {
      include: '*/scripts/lanes/model_pools.py',
      floor: 95,
    },
    {
      include: '*/scripts/lanes/model_pool_guard.py',
      floor: 95,
    },
    {
      include: '*/scripts/lanes/model_pool_calls.py',
      floor: 95,
    },
  ].map(row => Object.freeze(row))
);

/**
 * Hosted remaining-shard walls from merge-group run 53037838930, plus the
 * later 3-way node split. Equal estimates keep the old round-robin order.
 */
const VITEST_FILE_DURATION_MS = Object.freeze({
  'lib/__tests__/unstack-merged-parent.test.mjs': 61463,
  'lib/__tests__/mutation-diff.test.mjs': 45813,
  'lib/__tests__/postdeploy-probes-workflow.test.mjs': 33569,
  'lib/__tests__/auto-ready-green-drafts.test.mjs': 26394,
  'lib/__tests__/auto-ready-source-checks.contract.test.mjs': 26000,
  'lib/__tests__/rendering-reachability.test.mjs': 24925,
  'lib/__tests__/ci-typecheck-overlap.test.mjs': 22435,
  'lib/__tests__/changelog-source-guard.test.mjs': 18618,
  'lib/__tests__/component-certificate.test.mjs': 15290,
  'lib/__tests__/component-rendered-evaluator.test.mjs': 14706,
  'lib/__tests__/ci-unit-selection.test.mjs': 12987,
  'lib/__tests__/ci-fast-lanes.test.mjs': 51900,
});

function estimateStructuralCommandMs(command) {
  const text = String(command ?? '');
  if (
    text.startsWith('node --test ') &&
    !text.includes('--experimental-test-coverage')
  ) {
    const files = text.slice('node --test '.length).split(' ').filter(Boolean);
    return Math.max(1500, files.length * 630);
  }
  if (text.includes('vitest') && text.includes('--root scripts')) {
    const files = [
      ...text.matchAll(/(?:^| )((?:lib|scripts)\/\S+\.test\.mjs)/gu),
    ].map(match => match[1].replace(/^scripts\//u, ''));
    if (files.length === 0) return 20000;
    return files.reduce(
      (sum, file) => sum + (VITEST_FILE_DURATION_MS[file] ?? 1500),
      0
    );
  }
  if (
    text.includes('--experimental-test-coverage') ||
    text.includes('--coverage')
  )
    return 8000;
  if (text.includes('vitest')) return 15000;
  if (text.includes('pytest') || text.includes('coverage run')) return 10000;
  return 1500;
}

function packByDuration(items, total, durationOf) {
  const loads = Array.from({ length: total }, () => 0);
  const assigned = Array.from({ length: total }, () => []);
  const ranked = items
    .map((item, position) => ({
      item,
      position,
      ms: durationOf(item),
    }))
    .sort((a, b) => b.ms - a.ms || a.position - b.position);
  for (const entry of ranked) {
    let best = 0;
    for (let shard = 1; shard < total; shard += 1) {
      if (loads[shard] < loads[best]) best = shard;
    }
    loads[best] += entry.ms;
    assigned[best].push(entry);
  }
  return assigned.map(shard =>
    shard.sort((a, b) => a.position - b.position).map(entry => entry.item)
  );
}

/** @param {string | undefined} command */
function plainNodeArgs(command) {
  const prefix = 'node --test ';
  if (!command?.startsWith(prefix)) {
    throw new Error('Expected a plain Node test command');
  }
  const args = command.slice(prefix.length).split(' ');
  if (
    args.some(
      path =>
        !/^[\w.][\w./-]*\.test\.[cm]?[jt]s$/u.test(path) ||
        path.split('/').some(part => !part || part === '.' || part === '..')
    )
  ) {
    throw new Error('Expected explicit Node contract test paths');
  }
  return args;
}

/**
 * The orphan sweep follows pr-open. Its final plain Node invocation can
 * share the existing plain invocations two and four slots earlier. These
 * three positions always land on distinct workers in the three-way matrix.
 * Keep every coverage command and unrelated process at its original index.
 * @param {readonly string[]} parts
 */
function balanceScriptContracts(parts) {
  const marker = ' --test-coverage-include=scripts/pr-open.mjs ';
  const pr = parts.findIndex(command => command.includes(marker));
  if (pr < 0) return parts;
  const tail = pr + 1;
  const chain = parts[tail]?.split(' && ') ?? [];
  const args = plainNodeArgs(chain.pop());
  if (!chain.length || chain.includes('')) {
    throw new Error('Unexpected script-contract coverage chain');
  }
  const positions = [tail - 2, tail - 4, tail];
  const occupied = new Set([
    ...plainNodeArgs(parts[tail - 2]),
    ...plainNodeArgs(parts[tail - 4]),
  ]);

  // Node de-duplicates a repeated file within a process. Preserve repeated
  // argv in this batch, and keep any pre-existing companion run separate.
  const slots = [0, 1, 2, 1, 2, 0];
  const files = [...new Set(args)];
  const owners = new Map(
    files.map((file, i) => [
      file,
      occupied.has(file) ? 2 : slots[i % slots.length],
    ])
  );
  const balanced = [...parts];
  for (const [worker, index] of positions.entries()) {
    const paths = args.filter(file => owners.get(file) === worker);
    if (!paths.length) throw new Error('Empty Node contract batch');
    const prefix =
      index === tail ? chain.join(' && ') + ' && node --test' : parts[index];
    balanced[index] = prefix + ' ' + paths.join(' ');
  }
  return balanced;
}

/**
 * Deterministic matrix shard of the structural command pool for the
 * ci-fast (structural core) legs. Round-robin by list position keeps each
 * shard's long-pole mix even without measured per-command durations; the
 * per-shard timing table provides the data if a rebalance is ever needed.
 * The union of shards 1..n retains each process in order. The three-way
 * script contracts redistribute only explicit plain Node test arguments.
 * Invalid specs throw so a typo fails the lane closed instead of silently
 * running nothing.
 * @param {readonly string[]} parts
 * @param {string} spec — "k/n", 1-based
 */
export function selectStructuralShard(parts, spec) {
  const match = /^(\d+)\/(\d+)$/.exec(String(spec ?? '').trim());
  const index = match ? Number(match[1]) : Number.NaN;
  const total = match ? Number(match[2]) : Number.NaN;
  if (
    !match ||
    !Number.isInteger(index) ||
    !Number.isInteger(total) ||
    total < 1 ||
    index < 1 ||
    index > total
  ) {
    throw new Error(
      `CI_FAST_STRUCTURAL_SHARD must be "k/n" with 1 <= k <= n; got ${JSON.stringify(spec)}`
    );
  }
  const pool =
    total === 3 || total === 8 ? balanceScriptContracts(parts) : parts;
  if (total === 8)
    return packByDuration(pool, total, estimateStructuralCommandMs)[index - 1];
  return pool.filter((_, position) => position % total === index - 1);
}

/**
 * Retry a lanes pytest shard's failed nodes once, only when one to three
 * nodes failed (a wider failure is a real regression, never retried).
 * Merge-group ejections of unrelated product PRs came from timing-sensitive
 * lanes tests: test_update_installs_tested_release_and_only_moves_the_symlink
 * ejected 7 distinct PRs in 17h, each discarding the groups queued behind it.
 * A deterministic failure fails twice and still fails the shard; a pass on the
 * retry is surfaced as a ::warning naming the node so the flake stays visible.
 * POSIX sh: the shard output goes through a log file because sh has no
 * pipefail. Coverage from the retry appends to the shard's data file.
 */
export const LANES_RETRY_FUNCTION =
  'lanes_retry() { lr_id="$1"; lr_rc="$2"; lr_log="$3"; ' +
  'if [ "$lr_rc" -eq 0 ] || [ "$lr_rc" -eq 5 ]; then return "$lr_rc"; fi; ' +
  'lr_nodes="$(sed -n \'s/^FAILED \\(scripts\\/[^ ]*\\).*/\\1/p\' "$lr_log" | sort -u)"; ' +
  'lr_n="$(printf \'%s\\n\' "$lr_nodes" | grep -c .)"; ' +
  'if [ "$lr_n" -lt 1 ] || [ "$lr_n" -gt 3 ]; then return "$lr_rc"; fi; ' +
  'echo "::warning title=lanes pytest retry::shard $lr_id retried $lr_n failed node(s) once: $(printf \'%s \' $lr_nodes)"; ' +
  'COVERAGE_FILE="${RUNNER_TEMP:-/tmp}/jovie-lanes-$lr_id.coverage" python3 -m coverage run -a --branch -m pytest $lr_nodes -q -p no:cacheprovider --basetemp="${RUNNER_TEMP:-/tmp}/jovie-lanes-pytest-$lr_id-retry"; }; ';

/** @param {{ id: string, files: readonly string[], keyword?: string }} shard */
const lanesCoverageShard = ({ id, files, keyword }) =>
  `{ lanes_log="\${RUNNER_TEMP:-/tmp}/jovie-lanes-${id}.log"; lanes_phase_file="\${RUNNER_TEMP:-/tmp}/jovie-lanes-${id}-tim212.json"; rm -f "$lanes_phase_file"; JOVIE_TIM212_PHASE_FILE="$lanes_phase_file" PYTEST_ADDOPTS=-rf COVERAGE_FILE="\${RUNNER_TEMP:-/tmp}/jovie-lanes-${id}.coverage" python3 -m coverage run --branch -m pytest ${files.join(' ')} -q -p no:cacheprovider --basetemp="\${RUNNER_TEMP:-/tmp}/jovie-lanes-pytest-${id}"${keyword ? ` -k "${keyword}"` : ''} --durations=20 > "$lanes_log" 2>&1; lanes_rc=$?; cat "$lanes_log"; if [ -s "$lanes_phase_file" ]; then python3 -c 'import json, math, sys
try:
 d=json.load(open(sys.argv[1], encoding="utf-8")); p=d.get("phases", {}); keys=("fixture_preparation_s", "real_installer_s", "staged_proof_overhead_s", "lane_tests_proof_s", "policy_only_phase_s"); values=[f"{key}={float(p[key]):.3f}" for key in keys if isinstance(p.get(key), (int, float)) and math.isfinite(p[key]) and p[key] >= 0]; print("TIM212_STAGED_PHASE_SECONDS " + " ".join(values)) if values else None
except Exception:
 pass' "$lanes_phase_file" || :; fi; lanes_retry ${id} "$lanes_rc" "$lanes_log"; }`;

/**
 * Run one set of lanes coverage shards concurrently, then combine the set's
 * branch maps into one data file. Every background shard is waited on (no
 * short-circuit), so none outlives the command. The first non-zero shard
 * status is the command's status (the qualifiers in automation-verify read
 * pytest/coverage exit codes), and it fails the command before coverage is
 * combined.
 * @param {readonly { id: string, files: readonly string[], keyword?: string }[]} shards
 * @param {string} combinedName — ${RUNNER_TEMP}/<combinedName>.coverage output
 */
export const lanesCoverageRun = (shards, combinedName) => {
  const background = shards.slice(0, -1);
  const last = shards[shards.length - 1];
  const runShards = `{ ${LANES_RETRY_FUNCTION}${background.map(shard => `${lanesCoverageShard(shard)} & lanes_${shard.id}=$!;`).join(' ')} ${lanesCoverageShard(last)}; lanes_status=$?; ${background.map(shard => `wait "$lanes_${shard.id}"; lanes_shard=$?; [ "$lanes_status" -ne 0 ] || lanes_status=$lanes_shard;`).join(' ')} (exit "$lanes_status"); }`;
  // Wave 2 single-shard groups reuse the shard id as the group key
  // (`a`→`jovie-lanes-a.coverage`). Combining that path onto itself makes
  // coverage.py exit 1 with "No usable data files" after a green pytest —
  // the shard file is already the group artifact, so skip combine.
  if (shards.length === 1 && `jovie-lanes-${shards[0].id}` === combinedName) {
    return runShards;
  }
  if (shards.some(shard => `jovie-lanes-${shard.id}` === combinedName)) {
    throw new Error(`lanes coverage output overlaps an input: ${combinedName}`);
  }
  return `${runShards} && COVERAGE_FILE="\${RUNNER_TEMP:-/tmp}/${combinedName}.coverage" python3 -m coverage combine ${shards.map(shard => `"\${RUNNER_TEMP:-/tmp}/jovie-lanes-${shard.id}.coverage"`).join(' ')}`;
};

/** Files of the lanes coverage suite (one coverage map, sharded below). */
export const LANES_PYTEST_FILES = Object.freeze(
  'scripts/tests/test_factory_signals.py scripts/tests/test_factory_intake.py scripts/tests/test_backlog_admission.py scripts/tests/test_backlog_writer_guard.py scripts/tests/test_board_intake.py scripts/tests/test_capacity_limit.py scripts/tests/test_checkout_capacity.py scripts/tests/test_claude_lane.py scripts/tests/test_cloud_lane.py scripts/tests/test_codex_lane.py scripts/tests/test_conftest_host_isolation.py scripts/tests/test_continuity_clock.py scripts/tests/test_design_gate.py scripts/tests/test_devin_free_policy.py scripts/tests/test_disk_guard.py scripts/tests/test_doctor.py scripts/tests/test_doctor_keys.py scripts/tests/test_doctor_p0.py scripts/tests/test_public_feed.py scripts/tests/test_health_checks.py scripts/tests/test_main_health.py scripts/tests/test_epics.py scripts/tests/test_fix_red_statement_merge.py scripts/tests/test_execution_attempt.py scripts/tests/test_execution_attempt_matrix.py scripts/tests/test_gh_app_token.py scripts/tests/test_hud.py scripts/tests/test_hyperagent_cli.py scripts/tests/test_hyperagent_lane.py scripts/tests/test_issue_routing.py scripts/tests/test_lane_runner.py scripts/tests/test_process_stop_grace.py scripts/tests/test_model_families.py scripts/tests/test_model_pools.py scripts/tests/test_model_pool_guard.py scripts/tests/test_model_pool_calls.py scripts/tests/test_model_radar.py scripts/tests/test_pr_events.py scripts/tests/test_pr_events_repair_evidence.py scripts/tests/test_pr_events_blast_radius.py scripts/tests/test_pr_events_red_repair.py scripts/tests/test_pr_body_markup.py scripts/tests/test_priority_admission.py scripts/tests/test_qualification_guard.py scripts/tests/test_reason_lane.py scripts/tests/test_reason_publication.py scripts/tests/test_reason_dispatch.py scripts/tests/test_reason_events.py scripts/tests/test_incident_stage_events.py scripts/tests/test_remediation.py scripts/tests/test_repair_order.py scripts/tests/test_repair_win.py scripts/tests/test_service_census.py scripts/tests/test_shipping_attribution.py scripts/tests/test_shipping_origin.py scripts/tests/test_slo_freshness.py scripts/tests/test_telegram_archive.py scripts/tests/test_worktree_pool.py scripts/tests/test_worktree_sweep.py scripts/tests/test_fix_red_coverage_include.py scripts/tests/test_hyperagent_board_bridge.py scripts/tests/test_revert_first.py scripts/tests/test_intake_linear_relay.py scripts/tests/test_conflict_sweep.py scripts/tests/test_conflict_sweep_files.py scripts/tests/test_serialized_land.py'.split(
    ' '
  )
);

export const LANE_PYTHON_COVERAGE_INPUTS = new Set([
  'scripts/hyperagent/hyperagent.py',
  'scripts/hyperagent/install.py',
  'scripts/hyperagent/models.json',
  'scripts/lanes/reason.json',
  'scripts/tests/test_hyperagent_cli.py',
  ...[
    'backlog_admission',
    'backlog_writer_guard',
    'lane_runner',
    'qualification_guard',
    'pr_events',
    'remediation',
    'reason_lane',
    'reason_dispatch',
    'reason_publication',
    'doctor',
    'hud',
    'disk_guard',
    'worktree_sweep',
    'service_census',
    'hyperagent_lane',
    'codex_lane',
    'devin_free_policy',
    'execution_attempt',
    'gh_app_token',
  ].flatMap(name => [
    `scripts/lanes/${name}.py`,
    `scripts/tests/test_${name}.py`,
  ]),
  // The merge reader is exercised by the doctor transport/window regressions.
  'scripts/lanes/merge_evidence.py',
  // Immutable dependency classification is covered by the real lane gate tests.
  'scripts/lanes/dependency_diff.py',
  'scripts/tests/tim212_phase_timing.py',
]);

const LANES_RUNNER_FILE = 'scripts/tests/test_lane_runner.py';
/**
 * test_lane_runner.py is the one file too large for a whole-file shard, so its
 * tests form four disjoint buckets. Each bucket's `-k` expression also excludes
 * every earlier bucket, so a test that matches two class names still runs once.
 * Ordered by measured local duration (2026-12-10, coverage run with the exact
 * lane recipe): the single staged-release self-test dominated its shard at
 * 814s, the four original classes were ~82s together, the seven next slowest
 * classes ~35s, the remaining 744 tests ~40s. Every shard prints
 * `--durations=20` so the next rebalance uses hosted numbers.
 */
export const LANES_RUNNER_BUCKETS = Object.freeze([
  'test_update_installs_tested_release_and_only_moves_the_symlink',
  'DependencyOnlyGateTest or RunAgentTest or PreservedRecoveryTest or UpdateTest',
  [
    'TimerInstallerNodePathTests',
    'StagingGateAdmissionTest',
    'WorktreePublicationTest',
    'FleetObservationChildTest',
    'RepositoryBindingTest',
    'NoHumanHoldTest',
    'LifecycleOwnershipTest',
  ].join(' or '),
]);

const LANES_SHARD_G_FILES = Object.freeze([
  'scripts/tests/test_checkout_capacity.py',
  'scripts/tests/test_remediation.py',
  'scripts/tests/test_execution_attempt_matrix.py',
  'scripts/tests/test_codex_lane.py',
  'scripts/tests/test_worktree_pool.py',
]);
const LANES_SHARD_E_FILES = Object.freeze([
  'scripts/tests/test_worktree_sweep.py',
]);
const LANES_SHARD_F_FILES = Object.freeze([
  'scripts/tests/test_execution_attempt.py',
]);

/** @type {ReadonlyArray<{ id: string, files: readonly string[], keyword?: string }>} */
export const LANES_PYTEST_SHARDS = Object.freeze([
  ...['a1', 'b1', 'c1', 'd1'].map((id, index) => {
    const selected = LANES_RUNNER_BUCKETS[index];
    const prior = `not (${LANES_RUNNER_BUCKETS.slice(0, index).join(' or ')})`;
    return {
      id,
      files: [LANES_RUNNER_FILE],
      keyword:
        index === 0
          ? selected
          : selected
            ? `(${selected}) and ${prior}`
            : prior,
    };
  }),
  { id: 'e', files: LANES_SHARD_E_FILES },
  { id: 'f', files: LANES_SHARD_F_FILES },
  { id: 'g', files: LANES_SHARD_G_FILES },
  {
    id: 'h',
    files: LANES_PYTEST_FILES.filter(
      file =>
        file !== LANES_RUNNER_FILE &&
        !LANES_SHARD_E_FILES.includes(file) &&
        !LANES_SHARD_F_FILES.includes(file) &&
        !LANES_SHARD_G_FILES.includes(file)
    ),
  },
]);

/** JOV-18502: split script-contract Vitest for structural remaining shards. */
export const SCRIPT_CONTRACT_VITEST_SHARD_COUNT = 3;
export const SCRIPT_CONTRACT_DOC_FRESHNESS_COVERAGE_COMMAND =
  'pnpm exec vitest --root scripts --config vitest.config.mts run lib/__tests__/doc-freshness.test.mjs --coverage --coverage.include=lib/doc-review.mjs --coverage.include=lib/doc-freshness.mjs --coverage.reporter=text --coverage.reporter=json --coverage.reportsDirectory="${RUNNER_TEMP:-/tmp}/jovie-document-review-coverage" --coverage.thresholds.perFile=true --coverage.thresholds.lines=90 --coverage.thresholds.branches=80 --coverage.thresholds.functions=90';
export const SCRIPT_CONTRACT_CHANGELOG_COVERAGE_COMMAND =
  'pnpm exec vitest --root scripts --config vitest.config.mts run lib/__tests__/daily-changelog.test.mjs lib/__tests__/daily-changelog-publication.test.mjs lib/__tests__/daily-changelog-receipts.test.mjs --coverage --coverage.include=lib/daily-changelog.mjs --coverage.include=lib/daily-changelog-publication.mjs --coverage.include=lib/daily-changelog-receipts.mjs --coverage.include=lib/daily-changelog-collector.mjs --coverage.reporter=text --coverage.reporter=json --coverage.reportsDirectory="${RUNNER_TEMP:-/tmp}/jovie-changelog-coverage" --coverage.thresholds.perFile=true --coverage.thresholds.lines=85 --coverage.thresholds.branches=75 --coverage.thresholds.functions=82';
const stripScriptsPrefix = test => test.replace(/(^| )scripts\//gu, '$1');
export function uniqueScriptContractVitestFiles(tests) {
  return [...new Set(tests.flatMap(entry => entry.split(' ').filter(Boolean)))];
}
export function scriptContractVitestRun(tests) {
  return `pnpm exec vitest --root scripts --config vitest.config.mts run ${tests
    .map(stripScriptsPrefix)
    .join(' ')}`;
}
export function scriptContractVitestShardCommands(
  files,
  count = SCRIPT_CONTRACT_VITEST_SHARD_COUNT
) {
  return Array.from({ length: count }, (_, shard) =>
    scriptContractVitestRun(files.filter((_, index) => index % count === shard))
  );
}
export function scriptContractNodePool(prOpen, fullNodeCommand) {
  return Object.freeze([prOpen, fullNodeCommand.slice(prOpen.length + 4)]);
}
export function assembleScriptContractVitest(tests) {
  const files = uniqueScriptContractVitestFiles(tests);
  const shardCommands = scriptContractVitestShardCommands(files);
  return {
    files: Object.freeze(files),
    shardCommands: Object.freeze(shardCommands),
    command: `${scriptContractVitestRun(tests)} && ${SCRIPT_CONTRACT_DOC_FRESHNESS_COVERAGE_COMMAND} && ${SCRIPT_CONTRACT_CHANGELOG_COVERAGE_COMMAND}`,
    pool: Object.freeze([
      ...shardCommands,
      SCRIPT_CONTRACT_DOC_FRESHNESS_COVERAGE_COMMAND,
      SCRIPT_CONTRACT_CHANGELOG_COVERAGE_COMMAND,
    ]),
  };
}

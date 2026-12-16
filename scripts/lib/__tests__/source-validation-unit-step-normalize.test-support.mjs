import assert from 'node:assert/strict';
import {
  REUSE_STEP,
  SETUP_PLAYWRIGHT_AFTER_UNITS,
  SETUP_PLAYWRIGHT_BEFORE_CONTRACTS,
  UNIT_FLAKY_UPLOAD,
  UNIT_QUARANTINE,
  UNIT_WEB,
  WEB_RUNNER_GATE,
} from './source-validation-migration-constants.test-support.mjs';

/** @typedef {import('./source-validation-migration-constants.test-support.mjs').Step} Step */

/** @param {Step} step */
export function normalizeWebPartition(step) {
  if (![UNIT_WEB, UNIT_FLAKY_UPLOAD, UNIT_QUARANTINE].includes(step.name))
    return step;
  const ifExpr = String(step.if ?? '').replace(WEB_RUNNER_GATE, '');
  if (step.name !== UNIT_WEB) return { ...step, if: ifExpr };
  const env = { ...step.env };
  delete env.UNIT_RUNNER;
  const run = String(step.run).replace(
    '--shard="${UNIT_RUNNER%/*}/3"',
    '--shard=${{ matrix.shard }}'
  );
  return { ...step, if: ifExpr, env, run };
}

/** @param {Step} step */
function budgetStep(step) {
  if (step.name !== UNIT_WEB) return step;
  const run = String(step.run)
    .replace(
      /(?:budget=\$\(node scripts\/lib\/ci-vitest-heap\.mjs "\$\(nproc\)"\)\nread -r workers heap <<< "\$budget"\nexport NODE_OPTIONS="--max-old-space-size=\$heap"|export NODE_OPTIONS="--max-old-space-size=3072")/,
      [
        'heap_tool=scripts/lib/ci-vitest-heap.mjs',
        'heap_source="$(git ls-tree HEAD -- "$heap_tool")"',
        'if [[ -n "$heap_source" ]]; then',
        '  read -r heap_mode heap_type heap_blob _ <<< "$heap_source"',
        '  [[ "$heap_type" == blob && "$heap_mode" =~ ^100(644|755)$ && -f "$heap_tool" && ! -L "$heap_tool" ]] || exit 1',
        '  [[ "$(git hash-object --no-filters "$heap_tool")" == "$heap_blob" ]] || exit 1',
        'else',
        '  [[ ! -e "$heap_tool" && ! -L "$heap_tool" ]] || exit 1',
        '  [[ "$SOURCE_BASE_SHA" =~ ^[0-9a-f]{40}$ ]] || exit 1',
        '  [[ "$(git rev-parse --is-shallow-repository)" == false ]] || exit 1',
        '  source_fork="$(git merge-base --all "$SOURCE_BASE_SHA" HEAD)"',
        '  [[ "$source_fork" =~ ^[0-9a-f]{40}$ ]] || exit 1',
        '  for rev in "$source_fork" HEAD; do',
        '    present="$(git ls-tree "$rev" -- "$heap_tool")"',
        '    [[ -z "$present" ]] || exit 1',
        '  done',
        '  touched="$(git log --full-history -m --format=%H "$source_fork..HEAD" -- "$heap_tool")"',
        '  [[ -z "$touched" ]] || exit 1',
        '  heap_entry="$(mktemp "$RUNNER_TEMP/ci-vitest-heap-entry.XXXXXX")"',
        '  git ls-tree "$SOURCE_BASE_SHA" -- "$heap_tool" > "$heap_entry" ||',
        '    { heap_status=$?; rm -f "$heap_entry"; exit "$heap_status"; }',
        '  if ! read -r heap_mode heap_type heap_blob _ < "$heap_entry" ||',
        '    [[ "$heap_type" != blob || ! "$heap_mode" =~ ^100(644|755)$ || ! "$heap_blob" =~ ^[0-9a-f]{40}$ ]] ||',
        '    ! cmp -s "$heap_entry" <(printf \'%s %s %s\\t%s\\n\' "$heap_mode" "$heap_type" "$heap_blob" "$heap_tool"); then',
        '    rm -f "$heap_entry"',
        '    echo "Pinned source base heap helper is not a regular Git blob" >&2',
        '    exit 1',
        '  fi',
        '  rm -f "$heap_entry"',
        '  [[ "$(git cat-file -t "$heap_blob")" == blob ]] || exit 1',
        '  heap_dir="$(mktemp -d "$RUNNER_TEMP/ci-vitest-heap.XXXXXX")"',
        '  heap_tool="$heap_dir/ci-vitest-heap.mjs"',
        '  git cat-file blob "$heap_blob" > "$heap_tool"',
        'fi',
        'budget=$(node "$heap_tool" "$(nproc)")',
        'read -r workers heap <<< "$budget"',
        'export NODE_OPTIONS="--max-old-space-size=$heap"',
      ].join('\n')
    )
    .replace('--maxWorkers="$(nproc)"', '--maxWorkers="$workers"');
  return {
    ...step,
    env: {
      ...step.env,
      SOURCE_BASE_SHA: '${{ needs.source-base.outputs.sha }}',
    },
    run,
  };
}

/** @param {import('./source-validation-migration-constants.test-support.mjs').Job} job */
export function withVitestBudget(job) {
  return { ...job, steps: job.steps.map(budgetStep) };
}

/** Normalize pooled disk-read migration for unit job deepEqual. @param {Step} step */
export function normalizeDiskReadStep(step) {
  if (!step?.run?.includes('SOURCE_GUARD_MODULE')) return step;
  assert.match(step.run, /selectSourceGuards/);
  assert.match(step.run, /listAllChangedFiles/);
  if (step.run.includes('runSourceGuards')) {
    assert.match(step.run, /ci-source-guard-pool\.mjs/);
    assert.match(step.run, /process\.exitCode\s*=\s*code/);
  } else {
    assert.match(step.run, /spawnSync\(guard\.command/);
    assert.match(step.run, /process\.exitCode\s*=\s*exitCode/);
  }
  return {
    ...step,
    run: 'SOURCE_GUARDS_NORMALIZED',
    env: Object.fromEntries(
      Object.entries(step.env ?? {}).filter(
        ([key]) => key !== 'SOURCE_GUARD_CONCURRENCY'
      )
    ),
  };
}

/**
 * CI-28: metadata reuse also requires a successful unit 4/4 job on the proof run.
 * @param {Step} step
 * @param {{ requireCi28?: boolean }} [opts]
 */
export function normalizeReuseStep(step, opts = {}) {
  if (step?.id !== 'reuse' && step?.name !== REUSE_STEP) return step;
  const run = String(step.run ?? '');
  assert.match(run, /head_sha=\$HEAD_SHA&event=pull_request&status=completed/);
  assert.match(run, /\.conclusion == "success"/);
  if (opts.requireCi28 || /Affected Unit Tests \(4\/4\)/.test(run)) {
    assert.match(run, /Affected Unit Tests \(4\/4\)/);
    assert.match(run, /api-client\/cli\.ts/);
    if (opts.requireCi28) {
      assert.match(run, /Bind merged guard proof to base \$BASE_SHA/);
      assert.match(run, /git -C .* ls-remote --exit-code origin/);
      assert.match(run, /"\$live_base" == "\$BASE_SHA"/);
      assert.deepEqual(step.env, {
        ...step.env,
        BASE_REF: '${{ github.base_ref }}',
        BASE_SHA: '${{ github.event.pull_request.base.sha }}',
        REQUIRE_LIVE_BASE:
          "${{ github.job == 'unit' && contains(toJSON(matrix), '\"4/4\"') }}",
      });
    }
  } else {
    assert.match(run, /reuse=true/);
  }
  const env = { ...step.env };
  delete env.BASE_REF;
  delete env.BASE_SHA;
  delete env.REQUIRE_LIVE_BASE;
  return { ...step, env, run: 'PROOF_REUSE_NORMALIZED' };
}

/** @param {string} ifExpr */
export function ensureMergedReuseGate(ifExpr) {
  if (ifExpr.includes("steps.reuse.outputs.reuse != 'true'")) return ifExpr;
  if (ifExpr === "matrix.shard == '4/4'") {
    return "matrix.shard == '4/4' && steps.reuse.outputs.reuse != 'true'";
  }
  if (ifExpr.startsWith("matrix.shard == '4/4' && ")) {
    return ifExpr.replace(
      "matrix.shard == '4/4' && ",
      "matrix.shard == '4/4' && steps.reuse.outputs.reuse != 'true' && "
    );
  }
  return ifExpr;
}

/**
 * @param {string} id
 * @param {string} name
 * @param {number} keptLength
 * @param {number} addedLength
 * @param {Step[]} steps
 */
export function isPlaywrightWarmMovedToContracts(
  id,
  name,
  keptLength,
  addedLength,
  steps
) {
  return (
    name === SETUP_PLAYWRIGHT_AFTER_UNITS &&
    id === 'unit' &&
    keptLength === 1 &&
    addedLength === 0 &&
    steps.some(step => step.name === SETUP_PLAYWRIGHT_BEFORE_CONTRACTS)
  );
}

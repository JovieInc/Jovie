import assert from 'node:assert/strict';
import { normalizeAffTipPackSetup } from './source-validation-aff-tip-pack.test-support.mjs';
/** @typedef {import('./source-validation-migration-constants.test-support.mjs').Workflow} Workflow */
import {
  BRAND_STEP,
  DOCS_FIRST_STEP as DOCS_FIRST,
} from './source-validation-anti-slop-steps.test-support.mjs';
import {
  consumeControlSourceDispatchPreamble,
  normalizeControlLeanSetup,
} from './source-validation-control-lean.test-support.mjs';
import { normalizeCoverageMatrix } from './source-validation-coverage-migration.test-support.mjs';
import {
  BASE_PROOF,
  DISK_READ_GUARD,
  GUARD_ROLE,
  LEGACY_SOURCE_LANES,
  NOT_REUSED,
  PREPARE_MERGED,
  PRESERVE_MERGED,
  REMAINING_TWIN,
  SETUP_MERGED_BROWSERS,
  SETUP_MERGED_DEPS,
  SETUP_NODE,
  SETUP_PLAYWRIGHT,
  SOURCE_CONTRACT,
  SOURCE_CONTRACT_ROLE,
  SOURCE_LANES,
  TWIN_TSC_HOUR,
  TWIN_TSC_RESTORE,
  TYPECHECK_TWIN,
  UNIT_FLAKY_UPLOAD,
  UNIT_QUARANTINE,
  UNIT_WEB,
} from './source-validation-migration-constants.test-support.mjs';
import { normalizePinnedBase } from './source-validation-pinned-base.test-support.mjs';

const SOURCE_PARTITIONS = new Map(
  /** @type {Array<[string, [string, string | undefined]]>} */ ([
    ...[
      'Validate performance policy source bindings',
      'Measure actual installed source dependency graph',
      'Preserve exact source dependency evidence',
      'Validate customer changelog decision from trusted base',
      'Require a Linear issue reference from trusted base',
      'Check agent-context size after merge onto base',
      BRAND_STEP,
      DOCS_FIRST,
      'Classify product lanes with the trusted base classifier',
    ].map(name => [name, ["matrix.lane == 'types'", undefined]]),
    ['Setup Playwright (Chromium)', ["matrix.lane == 'components'", undefined]],
    [
      'Evaluate repository instruction contracts',
      ["matrix.lane == 'control'", undefined],
    ],
    [
      'Validate UI interaction source from trusted base',
      ["matrix.lane == 'components'", undefined],
    ],
    [
      'Verify onboarding recovery browser behavior',
      ["matrix.lane == 'components'", `\${{ ${NOT_REUSED} }}`],
    ],
    ...[
      'Restore pinned actionlint downloads',
      'Set up Go for source-pinned actionlint',
      'Lint changed workflows and actions (actionlint)',
    ].map(name => [name, ["matrix.lane == 'workflows'", NOT_REUSED]]),
    [
      'Verify changed CLI publication behavior',
      ["matrix.lane == 'control'", NOT_REUSED],
    ],
    [
      'Check layout-guard pen contracts are still rendered',
      ["matrix.lane == 'components'", NOT_REUSED],
    ],
    [
      'Lint changed web files against the shadcn baseline',
      ["matrix.lane == 'lint'", NOT_REUSED],
    ],
    ...['Resolve tsc cache hour', 'Restore web tsc incremental state'].map(
      name => [
        name,
        ["matrix.lane == 'types' || matrix.lane == 'test-types'", NOT_REUSED],
      ]
    ),
  ])
);

/** @param {Workflow} workflow @param {boolean} required */
function normalizeContractParallelism(workflow, required) {
  const matches = workflow.jobs.unit.steps.filter(
    step => step.name === 'Run CI contract tests read from disk'
  );
  if (
    !required &&
    !matches.some(step => step.run?.includes('--fileParallelism'))
  )
    return;
  assert.equal(matches.length, 1);
  const serial = String.raw`set -euo pipefail
# Same command and quarantine as the merge group's structural web lane.
command="$(node -e "import('./scripts/ci-fast-lanes.mjs').then(m => process.stdout.write(m.webCiContractTestsCommand()))")"
bash -c "$command"
`;
  const parallel = serial
    .replace(
      "# Same command and quarantine as the merge group's structural web lane.",
      "# Same selection and quarantine as the merge group's structural web lane.\n# This dedicated runner overlaps two isolated contract files."
    )
    .replace(
      'bash -c "$command"',
      'bash -c "$command --fileParallelism --maxWorkers=2"'
    );
  assert.equal(matches[0].run, parallel);
  matches[0].run = serial;
}

/** Normalize only the reviewed parallel topology. Unchanged objects are still
 * compared in full below, including every permission, condition and command.
 * @param {Workflow} workflow
 * @param {{ requireSourcePrepartition?: boolean, requireSplitSourceLanes?: boolean, requireContractParallelism?: boolean, requireAffTipPack?: boolean }} [options]
 */
export function normalizeParallelMigration(workflow, options = {}) {
  const result = structuredClone(workflow);
  /** @type {boolean} */
  let unitUsesSplitSourceLanes = false;
  normalizeContractParallelism(
    result,
    options.requireContractParallelism === true
  );
  normalizePinnedBase(result);
  result.jobs.coverage = normalizeCoverageMatrix(result.jobs.coverage);
  const source = result.jobs.deterministic;
  const parallel = source.strategy?.matrix?.lane !== undefined;
  const split = source.strategy?.matrix?.lane?.includes('control-contracts');
  if (options.requireSplitSourceLanes) assert.equal(split, true);
  const lanes = split ? SOURCE_LANES : LEGACY_SOURCE_LANES;
  if (parallel) {
    assert.equal(source.name, 'Source Validation (${{ matrix.lane }})');
    assert.deepEqual(source.strategy, {
      'fail-fast': true,
      matrix: { lane: lanes },
    });
    const partitions = new Map(SOURCE_PARTITIONS);
    if (split) {
      partitions.set('Evaluate repository instruction contracts', [
        "matrix.lane == 'control-contracts'",
        undefined,
      ]);
      partitions.set('Verify changed CLI publication behavior', [
        "matrix.lane == 'cli'",
        NOT_REUSED,
      ]);
      for (const name of [
        'Resolve tsc cache hour',
        'Restore web tsc incremental state',
      ]) {
        partitions.set(name, [
          "matrix.lane == 'types' || matrix.lane == 'test-types' || matrix.lane == 'stories-scripts'",
          NOT_REUSED,
        ]);
      }
      const setup = source.steps.filter(
        step => step.uses === './.github/actions/setup-node-pnpm'
      );
      assert.equal(setup.length, 1);
      assert.equal(setup[0].if, "matrix.lane != 'workflows'");
      delete setup[0].if;
      for (const expected of [
        {
          name: 'Prime workflow download runtime',
          if: "matrix.lane == 'workflows' && hashFiles('.github/actions/prime-node-toolcache/action.yml') != ''",
          uses: './.github/actions/prime-node-toolcache',
        },
        {
          name: 'Setup workflow download runtime',
          if: "matrix.lane == 'workflows'",
          uses: 'actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1',
          with: { 'node-version-file': '.nvmrc' },
        },
      ]) {
        const matches = source.steps.filter(
          step => step.name === expected.name
        );
        assert.deepEqual(matches, [expected]);
        source.steps = source.steps.filter(step => step.name !== expected.name);
      }
    }
    normalizeControlLeanSetup(source);
    source.name = 'Source Validation';
    delete source.strategy;
    for (const [name, [partition, previous]] of partitions) {
      const matches = source.steps.filter(step => step.name === name);
      assert.equal(matches.length, 1, name);
      const step = matches[0];
      assert.equal(
        step.if,
        previous === undefined
          ? partition
          : `(${partition}) && (${NOT_REUSED})`,
        name
      );
      if (previous === undefined) delete step.if;
      else step.if = previous;
    }
  }
  const contract = source.steps.find(step => step.name === SOURCE_CONTRACT);
  assert.ok(contract?.run && contract.env, SOURCE_CONTRACT);
  if (parallel) {
    assert.equal(contract.env.SOURCE_VALIDATION_LANE, '${{ matrix.lane }}');
    delete contract.env.SOURCE_VALIDATION_LANE;
  }
  contract.run = normalizeSourceCommands(
    contract.run,
    parallel ? lanes : undefined
  );

  const unit = result.jobs.unit;
  const matrix = unit.strategy?.matrix;
  if (matrix?.role && matrix.shard && Array.isArray(matrix.role)) {
    const parityInclude = (matrix.include ?? []).filter(
      row => row.role === 'parity'
    );
    const guardInclude = matrix.role.flatMap(role =>
      matrix.shard.map(shard => ({ role, shard }))
    );
    unit.strategy = {
      'fail-fast': unit.strategy['fail-fast'],
      matrix: {
        include: [...guardInclude, ...parityInclude],
      },
    };
  }
  if (
    !unit.strategy?.matrix?.include?.some(
      row => row.role === 'guard-unit' || row.role === 'source-contracts'
    ) &&
    unit.strategy?.matrix?.role === undefined
  ) {
    return result;
  }
  // CI-104: collapse Aff tip-pack / restore-first forms before Setup if rewrite.
  normalizeAffTipPackSetup(unit, {
    requireAffTipPack: Boolean(options.requireAffTipPack),
  });
  const splitSourceLanes =
    unit.strategy?.matrix?.include?.some(
      row => row.role === 'source-contracts'
    ) ||
    (Array.isArray(unit.strategy?.matrix?.role) &&
      unit.strategy.matrix.role.includes('source-contracts'));
  if (options.requireSplitSourceLanes) assert.equal(splitSourceLanes, true);
  unitUsesSplitSourceLanes = splitSourceLanes;
  const guardRows = Array.from({ length: 8 }, (_, index) => ({
    shard: `${index + 1}/8`,
    role: /** @type {const} */ ('guard-unit'),
  }));
  assert.deepEqual(unit.strategy, {
    'fail-fast': true,
    matrix: {
      include: [
        ...guardRows,
        ...(splitSourceLanes
          ? Array.from({ length: 8 }, (_, index) => ({
              shard: `${index + 1}/8`,
              role: 'source-contracts',
            }))
          : []),
        ...['typecheck', 'remaining'].flatMap(group =>
          ['1/3', '2/3', '3/3'].map(shard => ({
            shard: `${group}-${shard}`,
            role: 'parity',
            parity_group: group,
            parity_shard: shard,
          }))
        ),
        { shard: 'contracts', role: 'parity' },
      ],
    },
  });
  if (unitUsesSplitSourceLanes) {
    unit.name = 'Affected Unit Tests (${{ matrix.shard }})';
  }
  result.jobs.unit = {
    ...unit,
    strategy: {
      ...unit.strategy,
      matrix: { shard: ['1/4', '2/4', '3/4', '4/4'] },
    },
  };
  const oldGuard = "matrix.shard == '4/4'";
  const guardSteps = new Set([
    PREPARE_MERGED,
    PRESERVE_MERGED,
    SETUP_MERGED_DEPS,
    SETUP_MERGED_BROWSERS,
    DISK_READ_GUARD,
    BASE_PROOF,
    'Restore pinned validation tool releases',
    'Restore exact source head after merged guards',
    'Restore source head dependencies',
    'Restore source head browsers',
    'Restore exact source dependency proof',
  ]);
  const shardSteps = new Map([
    ['Run CI contract tests read from disk', ['contracts', '3/4']],
    ['Run packages/ui unit tests', ['1/8', '1/4']],
    ['Run Ovie route and private-boundary coverage', ['2/8', '2/4']],
  ]);
  for (const step of unit.steps) {
    if (step.name === SETUP_NODE) {
      // CI-104/CI-108: tip-lean early setup collapsed by normalizeAffTipPackSetup
      // into legacyCombined before this rewrite; accept live early/late too.
      const earlyTipLean = `${NOT_REUSED} && (matrix.role == 'guard-unit' || matrix.role == 'source-contracts' || matrix.parity_group == 'typecheck')`;
      const earlyGuard = `${NOT_REUSED} && ${GUARD_ROLE}`;
      const lateRemainingContracts = `${NOT_REUSED} && ((matrix.parity_group == 'remaining' && steps.mq-parity.outputs.remaining == 'true') || (matrix.shard == 'contracts' && steps.scope.outputs.ci == 'true'))`;
      const lateParity = `${NOT_REUSED} && ((matrix.parity_group == 'typecheck' && steps.mq-parity.outputs.typecheck == 'true') || (matrix.parity_group == 'remaining' && steps.mq-parity.outputs.remaining == 'true') || (matrix.shard == 'contracts' && steps.scope.outputs.ci == 'true'))`;
      const legacyCombined = `${NOT_REUSED} && (${GUARD_ROLE} || (matrix.parity_group == 'typecheck' && steps.mq-parity.outputs.typecheck == 'true') || (matrix.parity_group == 'remaining' && steps.mq-parity.outputs.remaining == 'true') || (matrix.shard == 'contracts' && steps.scope.outputs.ci == 'true'))`;
      assert.ok(
        step.if === earlyTipLean ||
          step.if === earlyGuard ||
          step.if === lateRemainingContracts ||
          step.if === lateParity ||
          step.if === legacyCombined,
        step.if
      );
      step.if = `${NOT_REUSED} && (${GUARD_ROLE} || steps.scope.outputs.web == 'true' || steps.scope.outputs.ui == 'true' || steps.scope.outputs.ovie == 'true' || steps.mq-parity.outputs.typecheck == 'true' || steps.mq-parity.outputs.remaining == 'true')`;
    }
    if (step.name === SETUP_PLAYWRIGHT) {
      // Current: remaining-only early warm. Baseline (origin/main): combined
      // Aff+remaining warm before units. Both rewrite to the same target if.
      const remainingOnly = `${NOT_REUSED} && matrix.parity_group == 'remaining' && steps.scope.outputs.web == 'true'`;
      const legacyCombined = `${NOT_REUSED} && (${GUARD_ROLE} || (matrix.parity_group == 'remaining' && steps.scope.outputs.web == 'true'))`;
      assert.ok(
        step.if === remainingOnly || step.if === legacyCombined,
        step.if
      );
      step.if = `${NOT_REUSED} && (${GUARD_ROLE} || steps.scope.outputs.web == 'true')`;
    }
    if (
      [
        REMAINING_TWIN,
        TYPECHECK_TWIN,
        TWIN_TSC_HOUR,
        TWIN_TSC_RESTORE,
      ].includes(step.name)
    ) {
      const group = step.name === REMAINING_TWIN ? 'remaining' : 'typecheck';
      const previous = group === 'remaining' ? '1/4' : '2/4';
      assert.equal(
        step.if,
        `${NOT_REUSED} && steps.mq-parity.outputs.${group} == 'true' && matrix.parity_group == '${group}'`
      );
      step.if = `${NOT_REUSED} && steps.mq-parity.outputs.${group} == 'true' && matrix.shard == '${previous}'`;
      if (step.name === REMAINING_TWIN || step.name === TYPECHECK_TWIN) {
        assert.equal(step.env.CI_FAST_LANE_SHARD, '${{ matrix.parity_shard }}');
        assert.equal(
          step.env.CI_FAST_LANE_BASE,
          '${{ needs.source-base.outputs.sha }}'
        );
        delete step.env.CI_FAST_LANE_SHARD;
        delete step.env.CI_FAST_LANE_BASE;
      }
    }
    if (guardSteps.has(step.name)) {
      if (step.if?.includes(SOURCE_CONTRACT_ROLE)) {
        step.if = step.if.replace(SOURCE_CONTRACT_ROLE, oldGuard);
      } else {
        assert.ok(step.if?.includes(GUARD_ROLE), step.name);
        step.if = step.if.replace(GUARD_ROLE, oldGuard);
      }
    } else if (
      [UNIT_WEB, UNIT_FLAKY_UPLOAD, UNIT_QUARANTINE].includes(step.name)
    ) {
      assert.ok(step.if?.includes(GUARD_ROLE), step.name);
      step.if = step.if.replace(GUARD_ROLE, "matrix.shard != '4/4'");
    } else if (shardSteps.has(step.name)) {
      const [current, previous] = shardSteps.get(step.name);
      const clause = `matrix.shard == '${current}'`;
      assert.ok(step.if?.includes(clause), step.name);
      step.if = step.if.replace(clause, `matrix.shard == '${previous}'`);
    }
    if (step.name === UNIT_WEB) {
      if (
        options.requireSourcePrepartition ||
        step.env.VITEST_SOURCE_PREPARTITION !== undefined
      ) {
        assert.equal(step.env.VITEST_SOURCE_PREPARTITION, 'true');
        delete step.env.VITEST_SOURCE_PREPARTITION;
        const partitionComment =
          '# Partition native candidates before --changed walks their graph.\n' +
          '# Older exact-head wrappers keep their original native shard mapping.';
        assert.ok(step.run.includes(partitionComment));
        step.run = step.run.replace(
          partitionComment,
          '# `--changed` keeps only tests whose module graph reaches the diff.'
        );
      }
      assert.ok(step.run.includes('--shard="$UNIT_RUNNER"'));
      step.run = step.run.replace(
        '--shard="$UNIT_RUNNER"',
        '--shard="${UNIT_RUNNER%/*}/3"'
      );
    }
    if (step.name === PREPARE_MERGED || step.name === DISK_READ_GUARD) {
      assert.equal(
        step.env.SOURCE_BASE_SHA,
        '${{ github.event.pull_request.base.sha }}'
      );
      delete step.env.SOURCE_BASE_SHA;
      const pinned =
        '[[ "$SOURCE_BASE_SHA" =~ ^[0-9a-f]{40}$ ]] || exit 1\n' +
        'git cat-file -e "$SOURCE_BASE_SHA^{commit}" || git fetch --no-tags origin "$SOURCE_BASE_SHA"\n' +
        'trusted_ref="$SOURCE_BASE_SHA"';
      const indent = step.name === DISK_READ_GUARD ? '  ' : '';
      const expected = pinned.replaceAll('\n', `\n${indent}`);
      assert.ok(
        step.run.includes(expected),
        `${step.name}: exact event base required`
      );
      step.run = step.run.replace(
        expected,
        'git fetch --no-tags origin "${{ github.base_ref }}"\n' +
          `${indent}trusted_ref="$(git rev-parse 'origin/\${{ github.base_ref }}^{commit}')"`
      );
    }
    if (step.name === DISK_READ_GUARD) {
      assert.equal(step.env.SOURCE_GUARD_SHARD, '${{ matrix.shard }}');
      delete step.env.SOURCE_GUARD_SHARD;
      assert.ok(
        step.run.includes(
          'listAllChangedFiles(process.cwd(), process.env.SOURCE_GUARD_TRUSTED_REF)'
        )
      );
      assert.ok(
        step.run.includes(
          'if (shard !== "1/1" && !/^[1-8]\\/8$/.test(shard ?? "")) throw new Error("Invalid required guard shard");'
        )
      );
      assert.ok(
        step.run.includes(
          'if (SOURCE_GUARD_SHARD_VERSION !== 1 && shard !== "1/8" && shard !== "1/1")'
        )
      );
      assert.ok(
        step.run.includes(
          '? { shard, base: process.env.SOURCE_GUARD_TRUSTED_REF } : {});'
        )
      );
      assert.match(step.run, /process\.exitCode = code;/);
    }
  }
  const reused = new Set();
  for (const job of Object.values(result.jobs)) {
    for (const step of job.steps ?? []) {
      if (step.id !== 'reuse' || reused.has(step)) continue;
      reused.add(step);
      assert.equal(
        step.env.REQUIRE_LIVE_BASE,
        "${{ github.job == 'unit' && matrix.role == 'guard-unit' }}"
      );
      step.env.REQUIRE_LIVE_BASE =
        "${{ github.job == 'unit' && contains(toJSON(matrix), '\"4/4\"') }}";
      const proof = unitUsesSplitSourceLanes
        ? String.raw`[.jobs[] | select(.name | test("^Affected Source Contracts \\([1-8]/8\\)$"))] as $guards
      | ($guards | length == 8)
      and ([$guards[].name] | unique | length == 8)
      and all($guards[]; .conclusion == "success"
        and ([.steps[]? | select(.name == $marker and .conclusion == "success")] | length == 1))`
        : String.raw`[.jobs[] | select(.name | test("^Affected Unit Tests \\([1-8]/8\\)$"))] as $guards
      | ($guards | length == 8)
      and ([$guards[].name] | unique | length == 8)
      and all($guards[]; .conclusion == "success"
        and ([.steps[]? | select(.name == $marker and .conclusion == "success")] | length == 1))`;
      assert.ok(
        step.run.includes(proof),
        'every distinct guard shard must prove the same base'
      );
      step.run = step.run.replace(
        proof,
        String.raw`([.jobs[] | select(.name == "Affected Unit Tests (4/4)" and .conclusion == "success"
        and ([.steps[]? | select(.name == $marker and .conclusion == "success")] | length == 1))]
        | length == 1)`
      );
    }
  }
  return result;
}

/** Preserve the full source command multiset while removing only the old
 * background-join wrapper and the new explicit dispatch wrapper.
 * @param {string} run @param {string[] | undefined} lanes
 */
function normalizeSourceCommands(run, lanes) {
  let lines = run
    .split('\n')
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('#'));
  if (lanes) {
    const commands = consumeControlSourceDispatchPreamble(lines, lanes);
    // Workflow tooling and CLI publication live in separate unchanged steps.
    // Every other lane owns one nonempty part of the original command union.
    for (const lane of lanes.filter(
      lane => !['workflows', 'cli'].includes(lane)
    )) {
      assert.equal(lines.shift(), `if selected ${lane}; then`);
      const end = lines.indexOf('fi');
      assert.ok(end > 0, `${lane}: nonempty source contract`);
      commands.push(...lines.splice(0, end));
      assert.equal(lines.shift(), 'fi');
    }
    assert.deepEqual(lines, []);
    lines = commands;
  } else {
    const background = new Set([
      'web_types_log="$(mktemp)"',
      '(',
      'TYPECHECK_SINGLEFLIGHT_DIR="$(mktemp -d)"',
      'export TYPECHECK_SINGLEFLIGHT_DIR',
      ') > "$web_types_log" 2>&1 &',
      'web_types_pid=$!',
      'web_types_status=0',
      'wait "$web_types_pid" || web_types_status=$?',
      'cat "$web_types_log"',
      'test "$web_types_status" -eq 0 || exit "$web_types_status"',
    ]);
    lines = lines.filter(line => !background.has(line));
  }
  // Owned compiler observation: normalize only this complete command. The
  // original-job comparison still pins every other command and step field.
  const webTests = 'pnpm --filter @jovie/web run typecheck:tests';
  lines = lines.map(line =>
    line === 'WEB_TEST_TYPECHECK_DIAGNOSTICS=1 ' + webTests ? webTests : line
  );
  return lines.sort().join('\n');
}

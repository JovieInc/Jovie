import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path, { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { SOURCE_GUARDS } from '../../ci-fast-lanes.mjs';
import {
  buildPreflightEnv,
  buildProgram,
  deriveSteps,
  expressionValues,
  splitStatements,
  substitute,
  WORKFLOW_PATH,
} from '../../preflight.mjs';
import { internallyShardedGuards } from './source-guard-coverage.test-support.mjs';
import { proofRun, runProofReuse } from './source-proof-reuse.test-support.mjs';

const { load } = createRequire(import.meta.url)('js-yaml');
const ROOT = path.resolve(import.meta.dirname, '../../..');
const workflow = load(
  readFileSync('.github/workflows/source-validation.yml', 'utf8')
);
const job = workflow.jobs.deterministic;
const script = job.steps
  .find(step => step.name === 'Run deterministic source contract')
  .run.replace(/\$\{\{[^}]+\}\}/gu, 'main');

test('only deterministic lanes with no live work skip checkout and install on a proof hit', () => {
  const proofOnly = ['test-types', 'stories-scripts', 'lint', 'cli'];
  const proofOnlyExpression = job.env?.SOURCE_PROOF_ONLY_LANE;
  assert.ok(proofOnlyExpression, 'missing proof-only lane expression');
  const reuseIndex = job.steps.findIndex(step => step.id === 'reuse');
  assert.ok(reuseIndex >= 0);
  const steps = job.steps.slice(reuseIndex + 1);
  const [checkout, history, setup] = steps;
  assert.match(checkout.uses, /^actions\/checkout@/);
  assert.equal(history.name, 'Fetch head and base history only');
  assert.equal(setup.uses, './.github/actions/setup-node-pnpm');
  for (const lane of job.strategy.matrix.lane)
    for (const reuse of ['true', 'false', '']) {
      const isProofOnly = Boolean(
        runInNewContext(proofOnlyExpression.slice(3, -2).trim(), {
          matrix: { lane },
        })
      );
      assert.equal(isProofOnly, proofOnly.includes(lane));
      const skip = isProofOnly && reuse === 'true';
      /** @param {{if?: string}} step */
      const executes = step =>
        !step.if ||
        Boolean(
          runInNewContext(step.if, {
            env: { SOURCE_PROOF_ONLY_LANE: String(isProofOnly) },
            matrix: { lane },
            steps: { reuse: { outputs: { reuse } } },
            hashFiles: () => 'present',
          })
        );
      assert.equal(executes(checkout), !skip, `${lane} checkout`);
      assert.equal(executes(history), !skip && lane !== 'control-contracts');
      assert.equal(executes(setup), !skip && lane !== 'workflows');
      if (skip)
        for (const step of steps)
          assert.equal(
            executes(step),
            false,
            `${lane}: ${step.name ?? step.uses}`
          );
    }
  assert.ok(workflow.jobs.ready.needs.includes('deterministic'));
});

test('local preflight resolves the hosted source matrix to its complete union', () => {
  const runnerTemp = mkdtempSync(join(tmpdir(), 'source-preflight-'));
  try {
    const contract = job.steps.find(
      step => step.name === 'Run deterministic source contract'
    );
    const values = expressionValues({
      base: 'main',
      headSha: 'a'.repeat(40),
      runnerTemp,
      env: {},
    });
    assert.equal(values['matrix.lane'], 'all');
    assert.deepEqual(substitute(contract.env.SOURCE_VALIDATION_LANE, values), {
      text: 'all',
      unresolved: [],
    });
  } finally {
    rmSync(runnerTemp, { recursive: true, force: true });
  }
});

function execute(lane, fail = '', nested = false) {
  const dir = mkdtempSync(join(tmpdir(), 'source-parallel-'));
  try {
    const log = join(dir, 'commands');
    writeFileSync(log, '');
    const selectors = join(dir, 'selectors');
    writeFileSync(selectors, '');
    const diagnostics = join(dir, 'diagnostics');
    writeFileSync(diagnostics, '');
    const contract = join(dir, 'contract.sh');
    writeFileSync(contract, script);
    writeFileSync(
      join(dir, 'git'),
      `#!/bin/sh
[ "$1" = rev-parse ] || exit 0
# CI-106 pin check: workflow expressions collapse to "main" in this fixture.
if [ "$2" = HEAD ]; then
  printf '%s' "$EXPECTED_HEAD"
elif [ "\${2#origin/}" != "$2" ]; then
  printf '%s' 'main'
else
  printf '%s' "$EXPECTED_HEAD"
fi
`,
      { mode: 0o755 }
    );
    for (const name of ['node', 'pnpm']) {
      writeFileSync(
        join(dir, name),
        `#!/bin/sh
printf '%s\\n' '${name}'\" $*\" >> "$COMMAND_LOG"
printf '%s\\n' "\${SOURCE_VALIDATION_LANE-unset}" >> "$SELECTOR_LOG"
printf '%s\\n' "\${WEB_TEST_TYPECHECK_DIAGNOSTICS-unset}" >> "$DIAGNOSTICS_LOG"
[ '${name}'\" $*\" != "$FAIL_COMMAND" ] || exit 23
if [ '${name}' = pnpm ] && [ "$*" = ci:control:test ] && [ "$FIXTURE_NESTED_CONTRACT" = true ] && [ "\${FIXTURE_NESTED_ACTIVE:-}" != true ]; then
  FIXTURE_NESTED_ACTIVE=true bash "$FIXTURE_CONTRACT"
  exit "$?"
fi
`,
        { mode: 0o755 }
      );
    }
    const result = spawnSync('bash', ['-eo', 'pipefail', '-c', script], {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${dir}:${process.env.PATH}`,
        EXPECTED_HEAD: 'a'.repeat(40),
        COMMAND_LOG: log,
        SELECTOR_LOG: selectors,
        DIAGNOSTICS_LOG: diagnostics,
        WEB_TEST_TYPECHECK_DIAGNOSTICS: undefined,
        FAIL_COMMAND: fail,
        SOURCE_VALIDATION_LANE: lane,
        FIXTURE_NESTED_CONTRACT: String(nested),
        FIXTURE_CONTRACT: contract,
      },
    });
    return {
      ...result,
      commands: readFileSync(log, 'utf8').trim().split('\n').filter(Boolean),
      selectors: readFileSync(selectors, 'utf8')
        .trim()
        .split('\n')
        .filter(Boolean),
      diagnostics: readFileSync(diagnostics, 'utf8')
        .trim()
        .split('\n')
        .filter(Boolean),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('required parallel source lanes execute exactly the complete serial contract', () => {
  const lanes = job.strategy?.matrix?.lane;
  assert.deepEqual(lanes, [
    'types',
    'test-types',
    'stories-scripts',
    'lint',
    'components',
    'control-contracts',
    'cli',
    'workflows',
  ]);
  assert.ok(workflow.jobs.ready.needs.includes('deterministic'));
  const all = execute('all');
  assert.equal(all.status, 0, all.stderr);
  assert.deepEqual(execute(undefined).commands, all.commands);
  const commands = lanes.flatMap(lane => {
    const result = execute(lane);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.selectors.every(selector => selector === 'unset'));
    return result.commands;
  });
  assert.deepEqual(commands.sort(), all.commands.sort());
  assert.equal(
    new Set(commands).size,
    commands.length,
    'each source command runs once'
  );
});

test('each assigned command fails its required source lane and unknown lanes fail closed', () => {
  const lanes = job.strategy?.matrix?.lane;
  assert.ok(lanes, 'parallel source lane matrix required');
  for (const lane of lanes) {
    for (const command of execute(lane).commands) {
      const result = execute(lane, command);
      assert.equal(result.status, 23, `${lane}: ${command}\n${result.stderr}`);
    }
  }
  assert.notEqual(execute('unknown').status, 0);
});

test('compiler observations are scoped to the web-test command', () => {
  const result = execute('all', '', true);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(
    result.diagnostics,
    result.commands.map(command =>
      command === 'pnpm --filter @jovie/web run typecheck:tests' ? '1' : 'unset'
    )
  );
});

test('residual source workers own the exact bounded command groups', () => {
  for (const [lane, commands] of [
    ['test-types', ['pnpm --filter @jovie/web run typecheck:tests']],
    [
      'stories-scripts',
      [
        'pnpm --filter @jovie/web run typecheck:stories',
        'pnpm run typecheck:scripts',
      ],
    ],
    ['control-contracts', ['pnpm ci:control:test']],
    ['cli', []],
    ['workflows', []],
  ]) {
    const result = execute(lane);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.commands, commands);
  }
  assert.notEqual(execute('control').status, 0);
});

test('hosted control selection cannot narrow nested source-contract regressions', () => {
  for (const command of [
    'pnpm typecheck',
    'pnpm --filter @jovie/web run typecheck:stories',
  ]) {
    const result = execute('control-contracts', command, true);
    assert.equal(result.status, 23, result.stdout + result.stderr);
    assert.ok(result.selectors.every(selector => selector === 'unset'));
    assert.ok(result.commands.includes(command));
    assert.deepEqual(
      result.commands.filter(command => command === 'pnpm ci:control:test'),
      ['pnpm ci:control:test']
    );
  }
});

test('required source-guard workers cover the complete contract on current and legacy trusted bases', () => {
  const unitShards = workflow.jobs.unit.strategy.matrix.include.filter(
    entry => entry.role === 'guard-unit'
  );
  assert.deepEqual(
    unitShards.map(entry => entry.shard).sort(),
    Array.from({ length: 8 }, (_, index) => `${index + 1}/8`)
  );
  assert.equal(
    workflow.jobs.unit.strategy.matrix.include.filter(
      entry => entry.role === 'source-contracts'
    ).length,
    8
  );
  const step = workflow.jobs.unit.steps.find(
    step =>
      step.name === 'Validate disk-read source contracts from trusted base'
  );
  assert.equal(
    step.if,
    "matrix.role == 'source-contracts' && steps.reuse.outputs.reuse != 'true'"
  );
  const unitRun = workflow.jobs.unit.steps.find(
    step => step.name === 'Run web unit tests related to the exact PR diff'
  );
  assert.equal(
    unitRun.if,
    "steps.reuse.outputs.reuse != 'true' && matrix.role == 'guard-unit' && steps.scope.outputs.web == 'true'"
  );
  const program = step.run.match(
    /<<'SOURCE_GUARDS'\n([\s\S]+?)\n\s*SOURCE_GUARDS/u
  )?.[1];
  assert.ok(program, 'real workflow guard program is required');
  const dir = mkdtempSync(join(tmpdir(), 'source-full-guards-'));
  const module = join(dir, 'ci-fast-lanes.mjs');
  const pool = join(dir, 'lib/ci-source-guard-pool.mjs');
  const sourceUrl = pathToFileURL(join(ROOT, 'scripts/ci-fast-lanes.mjs')).href;
  const poolUrl = pathToFileURL(
    join(ROOT, 'scripts/lib/ci-source-guard-pool.mjs')
  ).href;
  try {
    mkdirSync(join(dir, 'lib'));
    writeFileSync(
      module,
      `import { SOURCE_GUARDS } from ${JSON.stringify(sourceUrl)};\nexport const selectSourceGuards = () => SOURCE_GUARDS;\nexport const listAllChangedFiles = () => [];\n`
    );
    const invoke = shard =>
      spawnSync(process.execPath, ['--input-type=module', '-e', program], {
        cwd: ROOT,
        encoding: 'utf8',
        env: {
          ...process.env,
          SOURCE_GUARD_MODULE: module,
          SOURCE_GUARD_SHARD: shard,
          SOURCE_GUARD_TRUSTED_REF: 'b'.repeat(40),
        },
      });
    const expected = SOURCE_GUARDS.map(guard => guard.id).sort();
    const guardIds = result => {
      assert.equal(result.status, 0, result.stdout + result.stderr);
      return [
        ...result.stdout.matchAll(/^\[source-guards\] ([\w-]+): exit 0;/gmu),
      ].map(match => match[1]);
    };
    const shards = workflow.jobs.unit.strategy.matrix.include
      .filter(entry => entry.role === 'source-contracts')
      .map(entry => entry.shard);
    assert.deepEqual(
      shards.sort(),
      Array.from({ length: 8 }, (_, i) => `${i + 1}/8`)
    );
    const internallySharded = internallyShardedGuards(expected);
    const atomic = expected.filter(id => !internallySharded.includes(id));
    for (const supportsSharding of [true, false]) {
      writeFileSync(
        pool,
        [
          `import { runSourceGuards as run } from ${JSON.stringify(poolUrl)};`,
          supportsSharding
            ? 'export const SOURCE_GUARD_SHARD_VERSION = 1;'
            : '',
          "export const runSourceGuards = (guards, options) => run(guards, { ...options, execute: () => ({ code: 0, output: '' }) });",
        ].join('\n')
      );
      assert.deepEqual(guardIds(invoke('1/1')).sort(), expected);
      const hosted = shards.flatMap(shard => {
        const ids = guardIds(invoke(shard));
        if (!supportsSharding) {
          assert.deepEqual(ids.sort(), shard === '1/8' ? expected : []);
          return ids;
        }
        // The heavier runners each own a distinct internal partition per worker.
        assert.deepEqual(
          ids.filter(id => internallySharded.includes(id)).sort(),
          internallySharded
        );
        return ids.filter(id => !internallySharded.includes(id));
      });
      assert.deepEqual(hosted.sort(), supportsSharding ? atomic : expected);
      for (const invalid of ['', '2/1', '1/2', '1/4', '1/7', '0/8', '9/8']) {
        const rejected = invoke(invalid);
        assert.notEqual(rejected.status, 0, invalid);
        assert.match(rejected.stderr, /Invalid required guard shard/u);
        assert.doesNotMatch(rejected.stdout, /\[source-guards\]/u);
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('proof reuse requires every unique successful guard shard at the same base', () => {
  const jobs = Array.from({ length: 8 }, (_, index) => ({
    name: `Affected Source Contracts (${index + 1}/8)`,
    conclusion: 'success',
    steps: [
      {
        name: `Bind merged guard proof to base ${'b'.repeat(40)}`,
        conclusion: 'success',
      },
    ],
  }));
  const run = unitJobs =>
    runProofReuse({ runs: [proofRun(400, 'success')], unitJobs });
  assert.match(run(jobs).output, /reuse=true/);
  for (let index = 0; index < jobs.length; index++) {
    for (const replacement of [
      undefined,
      jobs[(index + 1) % jobs.length],
      { ...jobs[index], conclusion: 'failure' },
      {
        ...jobs[index],
        steps: [
          {
            name: `Bind merged guard proof to base ${'c'.repeat(40)}`,
            conclusion: 'success',
          },
        ],
      },
    ]) {
      const incomplete = jobs.flatMap((job, i) =>
        i !== index ? [job] : replacement ? [replacement] : []
      );
      assert.match(
        run(incomplete).output,
        /reuse=false/,
        `invalid shard ${index + 1}`
      );
    }
  }
});

// Execute the real workflow's typecheck lane without running tsc.
// This must keep the first failure even when the last command would succeed.
for (const [testsStatus, storiesStatus] of [
  [17, 0],
  [0, 23],
  [0, 0],
]) {
  test(`hook keeps source lane typecheck failures (${testsStatus}/${storiesStatus})`, () => {
    const step = deriveSteps(
      readFileSync(path.join(ROOT, WORKFLOW_PATH), 'utf8')
    ).find(item => item.name === 'Run deterministic source contract');
    assert.ok(step);
    const sourceStatements = splitStatements(step.run);
    const groups = sourceStatements.filter(statement =>
      /if selected (?:test-types|stories-scripts); then/.test(statement)
    );
    const dispatch = sourceStatements.find(statement =>
      statement.startsWith('selected()')
    );
    assert.ok(groups.length === 2 && dispatch);
    assert.match(groups.join('\n'), /typecheck:tests[\s\S]*typecheck:stories/);
    const dir = mkdtempSync(path.join(tmpdir(), 'pf-background-'));
    try {
      const shell = `pnpm() {
  printf '%s\\n' "$*" >> "$PREFLIGHT_TEST_COMMANDS"
  case "$*" in
    *typecheck:tests) return ${testsStatus} ;;
    *typecheck:stories) return ${storiesStatus} ;;
    *later-gate) return 29 ;;
    *) return 0 ;;
  esac
}
`;
      const statements = splitStatements(
        `${groups.join('\n')}\npnpm later-gate\npnpm final-success\n`
      );
      const result = spawnSync(
        'bash',
        [
          '-c',
          shell +
            `lane=all\n${dispatch}\n` +
            buildProgram(statements, {}, { qualification: true }),
        ],
        {
          env: {
            ...buildPreflightEnv(),
            TMPDIR: dir,
            PREFLIGHT_TEST_COMMANDS: path.join(dir, 'commands'),
          },
          encoding: 'utf8',
        }
      );
      assert.equal(result.status, 0, result.stderr);
      const results = [...result.stdout.matchAll(/@@PF-END (\d+) (\d+)/g)].map(
        match => Number(match[2])
      );
      const failure = testsStatus || storiesStatus;
      assert.deepEqual(
        results.filter(Boolean),
        failure ? [failure, 29] : [29],
        result.stdout
      );
      const commands = readFileSync(path.join(dir, 'commands'), 'utf8');
      assert.match(commands, /typecheck:tests/);
      assert.match(commands, /typecheck:stories/);
      assert.match(commands, /later-gate\nfinal-success/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

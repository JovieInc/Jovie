import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path, { join } from 'node:path';
import test from 'node:test';
import {
  buildPreflightEnv,
  buildProgram,
  deriveSteps,
  expressionValues,
  splitStatements,
  substitute,
  WORKFLOW_PATH,
} from '../../preflight.mjs';
import { proofRun, runProofReuse } from './source-proof-reuse.test-support.mjs';

const { load } = createRequire(import.meta.url)('js-yaml');
const workflow = load(
  readFileSync('.github/workflows/source-validation.yml', 'utf8')
);
const job = workflow.jobs.deterministic;
const script = job.steps
  .find(step => step.name === 'Run deterministic source contract')
  .run.replace(/\$\{\{[^}]+\}\}/gu, 'main');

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

function execute(lane, fail = '') {
  const dir = mkdtempSync(join(tmpdir(), 'source-parallel-'));
  try {
    const log = join(dir, 'commands');
    writeFileSync(log, '');
    writeFileSync(
      join(dir, 'git'),
      '#!/bin/sh\n[ "$1" != rev-parse ] || printf "%s" "$EXPECTED_HEAD"\n',
      { mode: 0o755 }
    );
    for (const name of ['node', 'pnpm']) {
      writeFileSync(
        join(dir, name),
        `#!/bin/sh\nprintf '%s\\n' '${name}'\" $*\" >> "$COMMAND_LOG"\n[ '${name}'\" $*\" != "$FAIL_COMMAND" ] || exit 23\n`,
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
        FAIL_COMMAND: fail,
        SOURCE_VALIDATION_LANE: lane,
      },
    });
    return {
      ...result,
      commands: readFileSync(log, 'utf8').trim().split('\n').filter(Boolean),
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
    'lint',
    'components',
    'control',
    'workflows',
  ]);
  assert.ok(workflow.jobs.ready.needs.includes('deterministic'));
  const all = execute('all');
  assert.equal(all.status, 0, all.stderr);
  const commands = lanes.flatMap(lane => {
    const result = execute(lane);
    assert.equal(result.status, 0, result.stderr);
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

test('proof reuse requires every unique successful guard shard at the same base', () => {
  const jobs = Array.from({ length: 8 }, (_, index) => ({
    name: `Affected Unit Tests (${index + 1}/8)`,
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

const ROOT = path.resolve(import.meta.dirname, '../../..');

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
    const group = sourceStatements.find(statement =>
      statement.includes('if selected test-types; then')
    );
    const dispatch = sourceStatements.find(statement =>
      statement.startsWith('selected()')
    );
    assert.ok(group && dispatch);
    assert.match(group, /typecheck:tests[\s\S]*typecheck:stories/);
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
        `${group}\npnpm later-gate\npnpm final-success\n`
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
      if (!testsStatus) assert.match(commands, /typecheck:stories/);
      assert.match(commands, /later-gate\nfinal-success/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

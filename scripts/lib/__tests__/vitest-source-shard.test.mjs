import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { load } from 'js-yaml';
import {
  effectiveSourceShardCount,
  planSourceShard,
  runArgsWithoutChanged,
  sourceShardArgs,
  sourceShardConfigText,
  workerVirtualShardIndices,
} from '../../../apps/web/scripts/vitest-source-shard.mjs';
import {
  literalTestGlob,
  sourceRelativePath,
  sourceShardConfig,
  VITEST_SOURCE_MAX_FILES_PER_SHARD,
} from '../../../apps/web/scripts/vitest-source-shard-config.mjs';
import { assertOriginalJobsRetained } from './source-validation-original-jobs.test-support.mjs';

const BASE = 'a'.repeat(40);
const ARGS = [
  'run',
  '--config=vitest.config.mts',
  '--passWithNoTests',
  '--pool=forks',
  '--maxWorkers=4',
  '--fileParallelism',
  '--retry=1',
  '--changed',
  BASE,
  '--shard=4/8',
  '--exclude=tests/quarantined.test.ts',
];

test('source planning retains execution semantics and removes graph work from listing', () => {
  const parsed = sourceShardArgs(ARGS);
  assert.equal(parsed.index, 4);
  assert.equal(parsed.count, 8);
  assert.deepEqual(
    parsed.run,
    ARGS.filter(arg => !arg.startsWith('--shard='))
  );
  assert.deepEqual(parsed.list, [
    'list',
    ...ARGS.slice(1).filter(
      arg => !['--changed', BASE, '--shard=4/8'].includes(arg)
    ),
  ]);
  assert.equal(parsed.run.filter(arg => arg.startsWith('--config=')).length, 1);
  const separated = sourceShardArgs([
    'run',
    '--config',
    'vitest.config.mts',
    '--changed',
    BASE,
    '--shard',
    '1/8',
  ]);
  assert.equal(separated.index, 1);
  assert.ok(separated.run.includes('--changed'));
});

test('ambiguous or unsupported source selection fails before any command executes', () => {
  for (const args of [
    ARGS.filter(arg => arg !== '--shard=4/8'),
    [...ARGS, '--shard=2/8'],
    [...ARGS, '--config=second.mts'],
    [...ARGS, '--changed', BASE],
    ARGS.map(arg => (arg === '--shard=4/8' ? '--shard=0/8' : arg)),
    ARGS.map(arg => (arg === '--shard=4/8' ? '--shard=9/8' : arg)),
    ARGS.map(arg => (arg === BASE ? 'main' : arg)),
    ...[
      '--related=app.ts',
      '--coverage',
      '--coverage.enabled=true',
      '--watch',
      '--sinceLastRun',
      '--json=result.json',
    ].map(arg => [...ARGS, arg]),
  ]) {
    assert.throws(
      () => sourceShardArgs(args),
      /Source shards|Unsupported source/
    );
  }
});

test('duration partition covers every native project instance exactly once across eight shards', () => {
  const root = mkdtempSync(join(tmpdir(), 'vitest-shard-plan-'));
  try {
    const records = Array.from({ length: 13 }, (_, index) => {
      const file = join(root, `file-${index}.test.ts`);
      writeFileSync(file, 'export {};\n');
      return { file, projectName: index % 2 ? 'jsdom' : 'node' };
    });
    records.push({ ...records[0], projectName: 'jsdom' });
    const durations = {
      files: new Map([['file-2.test.ts', 1000]]),
      defaultMs: 10,
    };
    const plans = Array.from({ length: 8 }, (_, index) =>
      planSourceShard(records, root, { index: index + 1, count: 8 }, durations)
    );
    const key = record => `${record.file}\0${record.projectName}`;
    const union = plans.flatMap(plan => plan.selected.map(key));
    assert.equal(new Set(union).size, records.length);
    assert.deepEqual(union.sort(), records.map(key).sort());
    assert.equal(new Set(plans.map(plan => plan.digest)).size, 1);
    assert.equal(
      plans.filter(plan =>
        plan.selected.some(record => record.file === records[0].file)
      ).length,
      1
    );
    for (let index = 0; index < 8; index++) {
      assert.deepEqual(
        planSourceShard(
          [...records].reverse(),
          root,
          { index: index + 1, count: 8 },
          durations
        ),
        plans[index]
      );
    }
    assert.throws(
      () =>
        planSourceShard([...records, records[0]], root, { index: 1, count: 8 }),
      /Duplicate/
    );
    assert.throws(
      () =>
        planSourceShard([{ file: records[0].file }], root, {
          index: 1,
          count: 8,
        }),
      /named project/
    );
    assert.throws(
      () => planSourceShard({}, root, { index: 1, count: 8 }),
      /Invalid/
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('project narrowing preserves all settings and keeps literal paths and empty projects exact', () => {
  const root = mkdtempSync(join(tmpdir(), 'vitest-shard-config-'));
  try {
    const original = {
      root,
      plugins: [{ name: 'original-plugin' }],
      resolve: { alias: { '@': root } },
      test: {
        setupFiles: ['setup.ts'],
        globalSetup: ['global.ts'],
        forceRerunTriggers: ['**/force-all'],
        exclude: ['quarantined.test.ts'],
        pool: 'forks',
        isolate: true,
        retry: 0,
        projects: ['node', 'jsdom'].map(name => ({
          extends: true,
          test: {
            name,
            environment: name,
            include: ['**/*.test.ts'],
            exclude: ['original-exclude'],
          },
        })),
      },
    };
    const selected = [
      {
        file: join(root, '(group)[literal]{a,b}!+@|*.test.ts'),
        projectName: 'node',
      },
    ];
    const manifest = { version: 1, root, selected };
    const narrowed = sourceShardConfig(original, manifest);
    const expected = structuredClone(original);
    expected.test.projects[0].test.include = [
      literalTestGlob('(group)[literal]{a,b}!+@|*.test.ts'),
    ];
    expected.test.projects[1].test.include = [];
    assert.deepEqual(narrowed, expected);
    assert.equal(
      narrowed.test.retry,
      0,
      'narrowing preserves disabled retries'
    );
    assert.equal(original.test.projects[0].test.include[0], '**/*.test.ts');
    const text = sourceShardConfigText(
      join(root, 'vitest.config.mts'),
      manifest
    );
    assert.match(text, /^import original from /u);
    assert.ok(text.includes('vitest.config.mts'));
    assert.equal(
      sourceShardConfigText(join(root, 'vitest.config.mts'), manifest),
      text
    );
    for (const mutate of [
      config => {
        config.test.include = ['**/*.test.ts'];
      },
      config => {
        config.test.projects[0].extends = false;
      },
      config => {
        config.test.projects[1].test.name = 'node';
      },
      config => {
        config.test.projects[0].test.includeSource = ['**/*.ts'];
      },
      config => {
        config.test.projects[0].test.typecheck = { enabled: true };
      },
      config => {
        config.test.experimental = { recordDependencies: true };
      },
      config => {
        config.test.projects = ['other.config.mts'];
      },
    ]) {
      const invalid = structuredClone(original);
      mutate(invalid);
      assert.throws(
        () => sourceShardConfig(invalid, manifest),
        /Unsupported|requires/
      );
    }
    assert.throws(
      () =>
        sourceShardConfig(original, {
          ...manifest,
          selected: [{ ...selected[0], projectName: 'missing' }],
        }),
      /Unknown/
    );
    assert.throws(
      () => sourceRelativePath(root, join(root, '..', 'outside.test.ts')),
      /outside/
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('caps changed-only prepartition fan-out and separates disk-read contracts from unit shards', () => {
  assert.equal(effectiveSourceShardCount(400, 8, 150), 8);
  assert.equal(effectiveSourceShardCount(1201, 8, 150), 9);
  assert.deepEqual(workerVirtualShardIndices(1, 8, 16), [1, 9]);
  assert.deepEqual(
    runArgsWithoutChanged(['run', '--changed', BASE, '--passWithNoTests']),
    ['run', '--passWithNoTests']
  );
});

test('only the eight required source unit workers opt into candidate prepartitioning', () => {
  const workflow =
    /** @type {import('./source-validation-migration-constants.test-support.mjs').Workflow} */ (
      load(readFileSync('.github/workflows/source-validation.yml', 'utf8'))
    );
  const unit = workflow.jobs.unit;
  const guardShards = unit.strategy.matrix.include.filter(
    entry => entry.role === 'guard-unit'
  );
  assert.equal(guardShards.length, 8);
  assert.equal(VITEST_SOURCE_MAX_FILES_PER_SHARD, 150);
  const steps = unit.steps.filter(
    step => step.env?.VITEST_SOURCE_PREPARTITION !== undefined
  );
  assert.equal(steps.length, 1);
  assert.equal(steps[0].env.VITEST_SOURCE_PREPARTITION, 'true');
  assert.equal(steps[0].env.UNIT_RUNNER, '${{ matrix.shard }}');
  assert.equal(steps[0].env.BASE_SHA, '${{ steps.scope.outputs.base }}');
  assert.equal(
    steps[0].if,
    "steps.reuse.outputs.reuse != 'true' && matrix.role == 'guard-unit' && steps.scope.outputs.web == 'true'"
  );
  assert.match(steps[0].run, /--changed "\$BASE_SHA" --passWithNoTests/u);
  assert.match(
    steps[0].run,
    /--shard="\$UNIT_RUNNER" \$\{\{ steps\.quarantine\.outputs\.unit_excludes \}\}/u
  );
  assert.equal(steps[0]['continue-on-error'], undefined);
  assert.equal(unit['continue-on-error'], undefined);
  assert.ok(workflow.jobs.ready.needs.includes('unit'));
  const beforePrepartition = structuredClone(workflow);
  const before = beforePrepartition.jobs.unit.steps.find(
    step => step.name === steps[0].name
  );
  delete before.env.VITEST_SOURCE_PREPARTITION;
  before.run = before.run.replace(
    '# Partition native candidates before --changed walks their graph.\n# Older exact-head wrappers keep their original native shard mapping.',
    '# `--changed` keeps only tests whose module graph reaches the diff.'
  );
  assertOriginalJobsRetained(workflow, beforePrepartition);
  assert.throws(() =>
    assertOriginalJobsRetained(beforePrepartition, beforePrepartition)
  );
});

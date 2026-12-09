import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { runSourceShard } from '../../../apps/web/scripts/vitest-source-shard.mjs';
import {
  fixture,
  fixtureEnv,
  nativeSelection,
  partitionSelections,
  runFixture,
} from './vitest-source-shard.test-support.mjs';

test('real pnpm test:fast partitions the native affected union exactly across eight workers', () => {
  const current = fixture();
  try {
    current.write('source.js', 'export const value = 2;\n');
    current.unit('tests/added.test.js');
    rmSync(join(current.root, 'tests/deleted.test.js'));
    rmSync(join(current.root, 'removed.js'));
    const native = runFixture(current);
    assert.equal(native.status, 0, native.output);
    assert.ok(native.names.includes('alpha::tests/added.test.js'));
    assert.ok(native.names.includes('beta::tests/shared.test.js'));
    assert.ok(
      !native.names.some(name =>
        /quarantined|always-excluded|tests\/deleted\.test/u.test(name)
      )
    );
    const all = [];
    let empty = 0;
    for (let index = 1; index <= 8; index++) {
      const result = runFixture(current, { shard: `${index}/8` });
      assert.equal(result.status, 0, result.output);
      assert.match(result.output, /\[source-vitest-shard\]/u);
      all.push(...result.names);
      empty += result.names.length === 0 ? 1 : 0;
      assert.ok(
        existsSync(join(current.root, `test-report.${index}-8.junit.xml`))
      );
      const flaky = JSON.parse(
        readFileSync(
          join(current.root, `test-report.${index}-8.flaky.json`),
          'utf8'
        )
      );
      assert.ok(Array.isArray(flaky.executions));
    }
    assert.ok(
      empty > 0,
      'An empty candidate/affected shard must still report normal success.'
    );
    assert.deepEqual(all.sort(), native.names);
    assert.equal(new Set(all).size, all.length);
    // The ordinary runner retains its original native shard path when the
    // source-only environment is absent, including exact heads from rollout.
    const ordinary = runFixture(current, { shard: '1/1', enabled: false });
    assert.equal(ordinary.status, 0, ordinary.output);
    assert.doesNotMatch(ordinary.output, /\[source-vitest-shard\]/u);
    assert.deepEqual(ordinary.names, native.names);
  } finally {
    current.cleanup();
  }
});

for (const changed of [
  'setup.mjs',
  'global.mjs',
  'fast.config.mts',
  'vitest.config.mts',
  'force-all.txt',
]) {
  test(`native changed selection retains global trigger ${changed} across every project/shard`, async () => {
    const current = fixture();
    try {
      const before = existsSync(join(current.root, changed))
        ? readFileSync(join(current.root, changed), 'utf8')
        : '';
      current.write(changed, `${before}\n// changed fixture input\n`);
      const native = await nativeSelection(current);
      assert.equal(native.relevant.length, native.records.length);
      const selections = await partitionSelections(current, native.records);
      const union = selections.flat();
      assert.equal(new Set(union).size, union.length);
      assert.deepEqual(union.sort(), native.relevant);
    } finally {
      current.cleanup();
    }
  });
}

test('real runner propagates runtime, discovery, duplicate-config and unsupported-config failures', () => {
  const current = fixture();
  try {
    current.write(
      'tests/failed.test.js',
      "import { it, expect } from 'vitest'; it('fails', () => expect(1).toBe(2));\n"
    );
    const failed = runFixture(current, { shard: '1/1' });
    assert.notEqual(failed.status, 0, failed.output);
    assert.ok(failed.report.numFailedTests > 0);
    const duplicated = runFixture(current, {
      shard: '1/1',
      extra: ['--config=second.config.mts'],
    });
    assert.notEqual(duplicated.status, 0, duplicated.output);
    assert.match(duplicated.output, /exactly one --config/u);
    current.write(
      'fast.config.mts',
      "throw new Error('discovery fixture failure');\n"
    );
    const discovery = runFixture(current, { shard: '1/1' });
    assert.notEqual(discovery.status, 0, discovery.output);
    assert.match(discovery.output, /candidate discovery failed/u);
    current.write(
      'fast.config.mts',
      `export default { root: ${JSON.stringify(current.root)}, test: { include: ['tests/*.test.js'], projects: [{ extends: true, test: { name: 'alpha' } }] } };\n`
    );
    const unsupported = runFixture(current, { shard: '1/1' });
    assert.notEqual(unsupported.status, 0, unsupported.output);
    assert.match(unsupported.output, /requires named inline projects/u);
  } finally {
    current.cleanup();
  }
});

test('discovery errors and malformed output fail closed and clean temporary files', async () => {
  const current = fixture();
  const args = [
    'run',
    `--config=${join(current.root, 'vitest.config.mts')}`,
    '--changed',
    current.base,
    '--shard=1/8',
  ];
  try {
    for (const content of [
      'not JSON',
      '{}',
      '[{"file":"relative.test.ts","projectName":"alpha"}]',
    ]) {
      let listedFile;
      let calls = 0;
      await assert.rejects(
        runSourceShard(
          args,
          async invocation => {
            calls++;
            assert.equal(invocation[0], 'list');
            listedFile = invocation
              .find(arg => arg.startsWith('--json='))
              .slice('--json='.length);
            writeFileSync(listedFile, content);
            return 0;
          },
          { cwd: current.root, env: fixtureEnv() }
        )
      );
      assert.ok(calls >= 1);
      assert.equal(existsSync(listedFile), false);
    }
    let calls = 0;
    await assert.rejects(
      runSourceShard(
        args,
        async () => {
          calls++;
          return 23;
        },
        { cwd: current.root, env: fixtureEnv() }
      ),
      /discovery failed \(23\)/u
    );
    assert.equal(calls, 1);
    await assert.rejects(
      runSourceShard(
        args,
        async () => {
          throw new Error('spawn fixture failure');
        },
        { cwd: current.root, env: fixtureEnv() }
      ),
      /spawn fixture failure/u
    );
    const status = await runSourceShard(
      args,
      async (invocation, env) => {
        assert.equal(env.VITEST_SOURCE_PREPARTITION, undefined);
        assert.equal(env.PRESERVED_FIXTURE_ENV, 'original');
        if (invocation[0] === 'list') {
          writeFileSync(
            invocation
              .find(arg => arg.startsWith('--json='))
              .slice('--json='.length),
            '[]'
          );
          return 0;
        }
        assert.equal(
          invocation.filter(arg => arg.startsWith('--config=')).length,
          1
        );
        assert.ok(!invocation.some(arg => arg.startsWith('--shard')));
        assert.ok(
          !invocation.some(
            arg => arg === '--changed' || arg.startsWith('--changed=')
          )
        );
        assert.equal(env.VITEST_JUNIT_OUTPUT_FILE, 'test-report.1-8.junit.xml');
        return 19;
      },
      {
        cwd: current.root,
        env: {
          VITEST_SOURCE_PREPARTITION: 'true',
          PRESERVED_FIXTURE_ENV: 'original',
        },
      }
    );
    assert.equal(status, 19);
  } finally {
    current.cleanup();
  }
});

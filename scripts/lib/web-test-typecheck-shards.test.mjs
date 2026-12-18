import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parseTscOutput } from '../typecheck-scripts.mjs';
import {
  mergeShardOutputs,
  partitionTypecheckRoots,
  shardedTscRunner,
} from './web-test-typecheck-shards.mjs';

const at = (file, message, code = 'TS2322') =>
  `apps/web/${file}(3,7): error ${code}: ${message}`;

test('partition keeps declarations in every shard and splits sorted sources contiguously', () => {
  assert.deepEqual(
    partitionTypecheckRoots(['d.ts.ts', 'c.ts', 'g.d.ts', 'a.ts', 'b.ts'], 2),
    [
      ['g.d.ts', 'a.ts', 'b.ts'],
      ['g.d.ts', 'c.ts', 'd.ts.ts'],
    ]
  );
  assert.equal(partitionTypecheckRoots(['a.ts'], 4).length, 1);
});

test('merge counts a location once even when shards order union members differently', () => {
  const merged = mergeShardOutputs([
    `${at('lib/a.ts', 'Type \'"a" | "b"\' is not assignable.')}\n  detail one\n`,
    `${at('lib/a.ts', 'Type \'"b" | "a"\' is not assignable.')}\n  detail one\n${at('tests/b.test.ts', 'other')}\n`,
  ]);
  const { counts } = parseTscOutput(merged);
  assert.equal(counts.get('apps/web/lib/a.ts')?.get('TS2322'), 1);
  assert.equal(counts.get('apps/web/tests/b.test.ts')?.get('TS2322'), 1);
  assert.match(merged, /detail one/);
});

test('merge keeps repeated diagnostics reported by one shard', () => {
  const twice = `${at('lib/a.ts', 'x')}\n${at('lib/a.ts', 'x')}\n`;
  const merged = mergeShardOutputs([twice, `${at('lib/a.ts', 'x')}\n`, twice]);
  assert.equal(
    parseTscOutput(merged).counts.get('apps/web/lib/a.ts')?.get('TS2322'),
    2
  );
});

test('a crashed shard stops the run and keeps its status', t => {
  const dir = mkdtempSync(join(tmpdir(), 'web-test-shards-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const calls = [];
  const run = shardedTscRunner({
    shardCount: 3,
    runTsc: options => {
      calls.push(options.tsconfig);
      if (options.extraArgs?.includes('--showConfig'))
        return {
          status: 0,
          output: JSON.stringify({ files: ['a.ts', 'b.ts', 'c.ts'] }),
        };
      return { status: 137, output: 'Killed\n' };
    },
  });
  const tsconfig = join(dir, 'tsconfig.test.json');
  const result = run({ tsconfig, extraArgs: [], prefix: 'fixture' });
  assert.equal(result.status, 137);
  assert.equal(calls.length, 2);
});

test('an unreadable resolved project fails closed', () => {
  const run = shardedTscRunner({
    shardCount: 2,
    runTsc: () => ({ status: 0, output: 'not json' }),
  });
  const result = run({ tsconfig: '/x/tsconfig.json', prefix: 'fixture' });
  assert.equal(result.status, 1);
  assert.match(result.output, /--showConfig/);
});

test('one shard is the unsharded compiler', () => {
  const runTsc = () => ({ status: 0, output: '' });
  assert.equal(shardedTscRunner({ shardCount: 1, runTsc }), runTsc);
});

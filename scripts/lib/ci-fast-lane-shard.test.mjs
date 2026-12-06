// ci-lane: script-contract-node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { LANE_GROUPS, selectLanes } from '../ci-fast-lanes.mjs';
import {
  consumeCiFastLaneSelection,
  selectCiFastLaneShard,
} from './ci-fast-lane-shard.mjs';

const runner = resolve('scripts/ci-fast-lanes.mjs');

test('lane shard settings fail closed and never leak into nested commands', () => {
  const env = {
    CI_FAST_LANE_SHARD: '2/3',
    CI_FAST_LANE_BASE: 'a'.repeat(40),
    KEEP: 'yes',
  };
  assert.deepEqual(consumeCiFastLaneSelection(env), {
    shard: { index: 2, count: 3 },
    base: 'a'.repeat(40),
  });
  assert.deepEqual(env, { KEEP: 'yes' });
  assert.deepEqual(consumeCiFastLaneSelection({}), {
    shard: undefined,
    base: undefined,
  });
  for (const value of ['', '0/3', '4/3', '1/0', '01/3', '1/3x', '1/65']) {
    const invalid = {
      CI_FAST_LANE_SHARD: value,
      CI_FAST_LANE_BASE: 'a'.repeat(40),
    };
    assert.throws(
      () => consumeCiFastLaneSelection(invalid),
      /Invalid source guard shard/u
    );
    assert.deepEqual(invalid, {});
  }
  assert.throws(
    () => consumeCiFastLaneSelection({ CI_FAST_LANE_SHARD: '1/3' }),
    /requires an immutable CI_FAST_LANE_BASE/u
  );
  for (const value of [
    '',
    'origin/main',
    'HEAD^',
    'a'.repeat(39),
    'A'.repeat(40),
  ]) {
    assert.throws(
      () => consumeCiFastLaneSelection({ CI_FAST_LANE_BASE: value }),
      /Invalid source guard base/u
    );
  }
});

test('every original lane remains exactly once across the complete required partition', () => {
  for (const group of Object.keys(LANE_GROUPS)) {
    const lanes = selectLanes(group);
    const shards = [1, 2, 3].map(index =>
      selectCiFastLaneShard(lanes, { index, count: 3 })
    );
    assert.deepEqual(
      shards
        .flat()
        .map(lane => lane.id)
        .sort(),
      lanes.map(lane => lane.id).sort()
    );
    for (const lane of lanes)
      assert.equal(shards.flat().filter(item => item === lane).length, 1);
    assert.deepEqual(selectCiFastLaneShard(lanes), lanes);
  }
  assert.deepEqual(
    selectCiFastLaneShard([{ id: 'only' }], { index: 3, count: 3 }),
    []
  );
});

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'ci-fast-lane-shard-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => {
    const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  git('init', '-q');
  git('config', 'user.name', 'fixture');
  git('config', 'user.email', 'fixture@example.invalid');
  writeFileSync(join(root, 'base.txt'), 'base');
  git('add', '.');
  git('commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD');
  mkdirSync(join(root, 'apps/web/lib'), { recursive: true });
  writeFileSync(
    join(root, 'apps/web/lib/fixture.ts'),
    'export const fixture = true;'
  );
  git('add', '.');
  git('commit', '-qm', 'source');
  // A later live base already contains the head. The resolved base still owns
  // this PR partition and must select the changed TypeScript program.
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  const bin = join(root, 'bin');
  mkdirSync(bin);
  writeFileSync(
    join(bin, 'pnpm'),
    `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(process.env.COMMAND_LOG, JSON.stringify({ args, shard: process.env.CI_FAST_LANE_SHARD, base: process.env.CI_FAST_LANE_BASE, turboBase: process.env.TURBO_SCM_BASE }) + '\\n');
process.exit(process.env.FAIL_TYPECHECK === 'true' && args.includes('turbo') ? 7 : 0);
`,
    { mode: 0o755 }
  );
  const log = join(root, 'commands.jsonl');
  const run = (settings = {}) => {
    writeFileSync(log, '');
    /** @type {NodeJS.ProcessEnv} */
    const env = {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      COMMAND_LOG: log,
      GITHUB_EVENT_NAME: 'pull_request',
      GITHUB_BASE_REF: 'main',
      CI_FAST_LANE_GROUP: 'typecheck',
      CI_FAST_LANE_BASE: base,
      CI_FAST_LANES_OUT: join(root, 'lanes.json'),
      TURBO_SCM_BASE: 'origin/main',
      ...settings,
    };
    delete env.GITHUB_STEP_SUMMARY;
    for (const key of [
      'CI_FAST_RUN_JOVIE_TYPECHECK',
      'CI_FAST_ONLY_STRUCTURAL',
      'CI_FAST_SKIP_LANE_IDS',
    ])
      delete env[key];
    const result = spawnSync(process.execPath, [runner], {
      cwd: root,
      env,
      encoding: 'utf8',
    });
    return {
      ...result,
      commands: readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map(line => JSON.parse(line)),
      receipt: JSON.parse(readFileSync(join(root, 'lanes.json'), 'utf8')),
    };
  };
  return { base, run };
}

test('real lane CLI runs the full typecheck union once against the immutable resolved base', t => {
  const { base, run } = fixture(t);
  const full = run({ CI_FAST_LANE_SHARD: undefined });
  assert.equal(full.status, 0, full.stderr);
  assert.equal(full.commands.length, 3);
  const shards = [1, 2, 3].map(index =>
    run({ CI_FAST_LANE_SHARD: `${index}/3` })
  );
  for (const shard of shards) {
    assert.equal(shard.status, 0, shard.stderr);
    assert.equal(shard.commands.length, 1);
    assert.equal(shard.commands[0].shard, undefined);
    assert.equal(shard.commands[0].base, undefined);
  }
  assert.deepEqual(
    shards.flatMap(item => item.commands.map(command => command.args)),
    full.commands.map(command => command.args)
  );
  assert.equal(shards[0].commands[0].turboBase, base);
  const failed = run({ CI_FAST_LANE_SHARD: '1/3', FAIL_TYPECHECK: 'true' });
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /1 lane\(s\) failed: typecheck/u);
});

test('invalid or missing immutable lane base rejects the CLI before any command runs', t => {
  const { run } = fixture(t);
  for (const settings of [
    { CI_FAST_LANE_SHARD: '4/3' },
    { CI_FAST_LANE_SHARD: '1/3', CI_FAST_LANE_BASE: undefined },
    { CI_FAST_LANE_BASE: 'origin/main' },
    { CI_FAST_LANE_BASE: '0'.repeat(40) },
  ]) {
    const result = run(settings);
    assert.equal(result.status, 1);
    assert.equal(result.commands.length, 0);
    assert.match(result.stderr, /setup failed/u);
  }
});

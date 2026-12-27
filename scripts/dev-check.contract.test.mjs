import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { availablePort, browserErrors, discover } from './dev-check.mjs';
import { spawnOwned, stopOwned } from './lib/owned-process.mjs';

test('report global and selected tab errors only', () => {
  const session = {
    url: 'http://localhost:3100/a?query=1',
    runtimeErrors: [{ message: 'failed', stack: [{ file: 'a.ts', line: 5 }] }],
  };
  assert.deepEqual(
    browserErrors(
      {
        configErrors: [{ message: 'config' }],
        sessionErrors: [
          session,
          { ...session, url: '/b', buildError: 'unrelated' },
        ],
      },
      '/a'
    ),
    ['config', 'a.ts:5 failed']
  );
  assert.deepEqual(browserErrors(null, '/a'), []);
});

test('dev:local startup leaves the worktree and agent instructions unchanged', async t => {
  if (process.env.JOVIE_PREFLIGHT_DEPTH)
    return t.skip('preflight must never launch Next');
  if (await discover()) return t.skip('already running');
  const status = () =>
    execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' });
  const rules = () => readFileSync('apps/web/AGENTS.md', 'utf8');
  const before = [status(), rules()];
  const child = spawnOwned(process.execPath, ['scripts/dev-fast.mjs'], {
    cwd: 'apps/web',
    stdio: 'inherit',
    env: {
      ...process.env,
      PORT: await availablePort(),
      NEXT_TELEMETRY_DISABLED: '1',
    },
  });
  try {
    const deadline = Date.now() + 60_000;
    while (!(await discover())) {
      assert.equal(child.exitCode, null);
      assert.ok(Date.now() < deadline, 'dev server did not start');
      await delay(250);
    }
    assert.deepEqual([status(), rules()], before);
  } finally {
    await stopOwned(child);
  }
});

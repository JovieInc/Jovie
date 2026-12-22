import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const SLOT = fileURLToPath(
  new URL('../../typecheck-slot.mjs', import.meta.url)
);

function runSlot(env, argv) {
  return new Promise(resolve => {
    const child = spawn('node', [SLOT, '--', ...argv], {
      env: { ...process.env, ...env },
      stdio: 'ignore',
    });
    child.on('exit', code => resolve(code));
  });
}

// Each job appends + on start, waits until the expected number of starts is in
// the log, holds 400ms, then appends -. Overlap follows observed starts, not a
// fixed sleep, so a late start cannot miss the window. The wait is bounded at
// about 10s. A missing start appends - and exits 4, so an unclosed start cannot
// inflate the replayed peak.
const HOLD_MS = 400;
const START_WAIT_MS = 10_000;
const START_POLL_MS = 20;

function job(log, expectedStarts) {
  const slices = START_WAIT_MS / START_POLL_MS;
  const script = [
    "const fs=require('fs');",
    `const log=${JSON.stringify(log)};`,
    `const expected=${expectedStarts};`,
    "fs.appendFileSync(log,'+\\n');",
    `for(let i=0;i<${slices};i++){`,
    "const seen=fs.readFileSync(log,'utf8').split('+').length-1;",
    'if(seen>=expected)break;',
    'Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,',
    `${START_POLL_MS});`,
    '}',
    "if(fs.readFileSync(log,'utf8').split('+').length-1<expected){",
    "fs.appendFileSync(log,'-\\n');process.exit(4);}",
    `setTimeout(()=>fs.appendFileSync(log,'-\\n'),${HOLD_MS});`,
  ].join('');
  return ['node', '-e', script];
}

function replay(log) {
  let live = 0;
  let peak = 0;
  let starts = 0;
  for (const line of readFileSync(log, 'utf8').trim().split('\n')) {
    live += line === '+' ? 1 : -1;
    starts += line === '+' ? 1 : 0;
    peak = Math.max(peak, live);
  }
  return { peak, starts };
}

test('n+1 concurrent callers queue behind n slots and all succeed', {
  skip: process.platform !== 'linux',
}, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'slots-'));
  const log = join(dir, 'log');
  const env = {
    GEM_TYPECHECK_SLOTS: '2',
    GEM_TYPECHECK_LOCK_DIR: dir,
    GEM_TYPECHECK_POLL_MS: '50',
  };
  const codes = await Promise.all(
    [1, 2, 3].map(() => runSlot(env, job(log, 2)))
  );
  assert.deepEqual(codes, [0, 0, 0]);
  assert.deepEqual(replay(log), { peak: 2, starts: 3 });
  assert.equal(
    await runSlot({ GEM_TYPECHECK_SLOTS: '1', GEM_TYPECHECK_LOCK_DIR: dir }, [
      'node',
      '-e',
      'process.exit(3)',
    ]),
    3
  );
});

test('exit codes pass through and an unset env does not throttle', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'slots-'));
  const log = join(dir, 'log');
  const env = { GEM_TYPECHECK_SLOTS: '', GEM_TYPECHECK_LOCK_DIR: dir };
  assert.equal(await runSlot(env, ['node', '-e', 'process.exit(3)']), 3);
  await Promise.all([1, 2, 3].map(() => runSlot(env, job(log, 3))));
  assert.equal(replay(log).peak, 3);
});

test('a nested caller inside a held slot runs at once instead of waiting on itself', {
  skip: process.platform !== 'linux',
}, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'slots-'));
  const log = join(dir, 'log');
  const env = {
    GEM_TYPECHECK_SLOTS: '1',
    GEM_TYPECHECK_LOCK_DIR: dir,
    GEM_TYPECHECK_POLL_MS: '50',
  };
  // The only slot is held by the outer call; the inner call must not queue behind it.
  const nested = ['node', SLOT, '--', ...job(log, 1)];
  const code = await Promise.race([
    runSlot(env, nested),
    new Promise(resolve => setTimeout(() => resolve('deadlock'), 5000)),
  ]);
  assert.equal(code, 0);
  assert.deepEqual(replay(log), { peak: 1, starts: 1 });
});

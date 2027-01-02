import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { acquireSlot, slotsBusy } from '../preflight-lock.mjs';
import { hostOverloaded } from '../preflight-scope.mjs';

const tmp = () => mkdtempSync(path.join(tmpdir(), 'pf-slot-'));
const SCRIPTS = path.resolve(import.meta.dirname, '../..');
/** Node flag that fakes a host with 16 cores, 3 of them usable. */
const preload = body =>
  `--import=data:text/javascript,${encodeURIComponent(body)}`;
const host = load =>
  preload(`
import os from 'node:os';
import { syncBuiltinESMExports } from 'node:module';
os.cpus = () => Array(16).fill({});
os.availableParallelism = () => 3;
os.loadavg = () => [${load}, 0, 0];
syncBuiltinESMExports();`);
const cleanEnv = extra => {
  const env = { ...process.env, ...extra };
  for (const k of ['CI', 'GEM_TYPECHECK_SLOTS', 'NODE_TEST_CONTEXT'])
    if (!(k in extra)) delete env[k];
  return env;
};

/** Run the real hook with stub `node` and `ssh`; returns what it started. */
function runHook(/** @type {any} */ { code, out = '', env = {} }) {
  const dir = tmp();
  const stub = (name, body) =>
    writeFileSync(path.join(dir, name), `#!/bin/sh\n${body}\n`, {
      mode: 0o755,
    });
  stub('node', `echo "$*" >> '${dir}/calls'; echo '${out}'; exit ${code}`);
  stub('ssh', `echo ssh >> '${dir}/calls'; exit 255`);
  const r = spawnSync(
    process.execPath,
    [host(10), path.join(SCRIPTS, 'hooks/prepush-preflight.mjs')],
    {
      encoding: 'utf8',
      env: cleanEnv({
        PATH: `${dir}:${process.env.PATH}`,
        JOVIE_PREFLIGHT_LOCK_DIR: dir,
        JOVIE_PREFLIGHT_LEDGER_DIR: dir,
        JOVIE_PREPUSH_BACKEND: '',
        JOVIE_PREPUSH_REMOTE: '',
        JOVIE_PREPUSH_LOAD_FACTOR: '',
        ...env,
      }),
    }
  );
  const calls = readFileSync(path.join(dir, 'calls'), 'utf8').trim();
  const row = JSON.parse(readFileSync(path.join(dir, 'prepush.jsonl'), 'utf8'));
  rmSync(dir, { recursive: true, force: true });
  return { status: r.status, calls: calls.split('\n'), row, err: r.stderr };
}
const LOCAL_CALL = 'scripts/preflight-changed.mjs --hook --fast';

test('an explicit local backend never starts another one, whatever the result', () => {
  for (const [code, out, outcome] of [
    [0, '', 'pass'],
    [1, 'AssertionError', 'fail'],
    [1, 'Test timed out after 5000ms', 'defer'],
    ...[75, 127, 137, 143, 255].map(c => [c, '', 'defer']),
  ]) {
    const r = runHook({ code, out, env: { JOVIE_PREPUSH_BACKEND: 'local' } });
    assert.deepEqual(r.calls, [LOCAL_CALL], `exit ${code} ${out}`);
    assert.equal(r.status, code);
    assert.equal(r.row.outcome, outcome);
  }
});

test('a run that cannot get the slot defers instead of moving to another backend', () => {
  const local = runHook({ code: 75, env: { JOVIE_PREPUSH_REMOTE: '0' } });
  assert.deepEqual(local.calls, [LOCAL_CALL]);
  assert.equal(local.status, 75);
  assert.match(local.err, /push deferred/);
  const gem = runHook({
    code: 75,
    out: 'PREFLIGHT_SLOT_DEFERRED busy',
    env: { JOVIE_PREPUSH_BACKEND: 'gem' },
  });
  assert.deepEqual(gem.calls, [
    'ssh', // the load probe only
    'scripts/preflight-remote.mjs --bundle --queue-max-sec 90 --fast',
  ]);
  assert.equal(gem.row.outcome, 'defer');
});

test('the hook judges load against usable CPU, not every core on the host', () => {
  const r = runHook({ code: 0 });
  assert.equal(r.row.cores, 3);
  assert.deepEqual(r.calls, [
    'ssh',
    'scripts/preflight-remote.mjs --backend actions',
  ]);
});

/** Run the real preflight:changed on a repo whose one check is `command`. */
function runPreflight({ command, env, flags = [] }) {
  const repo = tmp();
  const git = (...a) =>
    assert.equal(spawnSync('git', a, { cwd: repo }).status, 0, a.join(' '));
  const w = (f, c) => {
    mkdirSync(path.dirname(path.join(repo, f)), { recursive: true });
    writeFileSync(path.join(repo, f), c);
  };
  w('pnpm-lock.yaml', 'lockfileVersion: 9.0\n');
  w('node_modules/.pnpm/lock.yaml', 'lockfileVersion: 9.0\n');
  mkdirSync(path.join(repo, 'apps/web/node_modules'), { recursive: true });
  w('.gitignore', 'node_modules/\nscripts/\nran\n');
  git('init', '-b', 'main');
  git('config', 'user.email', 'preflight@test.jovie');
  git('config', 'user.name', 'Preflight Test');
  git('add', '-A');
  git('commit', '-m', 'base');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  git('checkout', '-qb', 'feature');
  w('changed.txt', 'x\n');
  git('add', '-A');
  git('commit', '-m', 'change');
  w(
    'scripts/ci-fast-lanes.mjs',
    `export const selectSourceGuards = () => [{ id: 'probe', command: ${JSON.stringify(command)} }];\n`
  );
  w(
    'scripts/lib/source-validation-manifest.mjs',
    'export const selectManifestGuards = () => [];\n'
  );
  const r = spawnSync(
    process.execPath,
    [
      ...flags,
      path.join(SCRIPTS, 'preflight-changed.mjs'),
      '--repo',
      repo,
      '--fast',
    ],
    {
      cwd: repo,
      encoding: 'utf8',
      env: cleanEnv({
        JOVIE_PREFLIGHT_DEPTH: '',
        JOVIE_PR_BODY_FILE: '',
        ...env,
      }),
    }
  );
  const ran = existsSync(path.join(repo, 'ran'));
  rmSync(repo, { recursive: true, force: true });
  return { status: r.status, ran, out: r.stdout + r.stderr };
}

test('preflight:changed starts no check and exits 75 when the slot stays busy', async () => {
  const dir = tmp();
  const held = await acquireSlot({
    dir: path.join(dir, 'preflight-slots'),
    label: 'holder',
  });
  const r = runPreflight({
    command: 'touch ran',
    env: {
      JOVIE_PREFLIGHT_LEDGER: 'on',
      JOVIE_PREFLIGHT_LEDGER_DIR: dir,
      JOVIE_PREFLIGHT_LOCK_DIR: dir,
    },
    // Every clock read is 21 minutes after the last, past the real wait limit.
    flags: [
      preload(
        'const now = Date.now(); let n = 0; Date.now = () => now + 1260000 * n++;'
      ),
    ],
  });
  held.release();
  assert.equal(r.ran, false, r.out);
  assert.equal(r.status, 75, r.out);
  assert.match(r.out, /PREFLIGHT_SLOT_DEFERRED .*holder.*no checks ran/);
});

test('a check that timed out under load defers the run; it is never a pass', () => {
  const r = runPreflight({
    command: 'touch ran; exit 124',
    env: { JOVIE_PREFLIGHT_LEDGER: 'off' },
    flags: [host(50)],
  });
  assert.equal(r.ran, true, r.out);
  assert.equal(r.status, 75, r.out);
  assert.doesNotMatch(r.out, /all clear/);
});

test('quota overload is detected but never turns a red into a pass', async () => {
  const { settleResult } = await import('../preflight-scope.mjs');
  const os = createRequire(import.meta.url)('node:os');
  const real = { ...os };
  Object.assign(os, {
    cpus: () => Array(16).fill({}),
    availableParallelism: () => 3,
    loadavg: () => [10, 10, 10],
  });
  syncBuiltinESMExports();
  try {
    assert.equal(hostOverloaded({}), true);
    const check = { id: 'x', name: 'x', run: async () => ({ code: 0 }) };
    const ctx = { env: {}, paths: [], cwd: '.' };
    const red = await settleResult(check, { code: 1, out: 'boom' }, ctx);
    assert.equal(red.code, 1);
    const slow = await settleResult(check, { code: 124, out: '' }, ctx);
    assert.equal(slow.inconclusive, true);
  } finally {
    Object.assign(os, {
      cpus: real.cpus,
      availableParallelism: real.availableParallelism,
      loadavg: real.loadavg,
    });
    syncBuiltinESMExports();
  }
});

const turn = () => new Promise(r => setImmediate(r));

test('waiting runs take the slot in arrival order, skipping a dead waiter', async () => {
  const dir = tmp();
  const quiet = { dir, log() {} };
  const first = await acquireSlot(quiet);
  mkdirSync(path.join(dir, 'queue'), { recursive: true });
  writeFileSync(
    path.join(dir, 'queue/000000000000001-dead.json'),
    JSON.stringify({ pid: 2 ** 22 + 12345 })
  );
  /** @type {(value?: any) => void} */
  let wake = () => {};
  const slow = acquireSlot({
    ...quiet,
    sleep: () =>
      new Promise(r => {
        wake = r;
      }),
  });
  let eagerDone = false;
  const eager = acquireSlot({ ...quiet, sleep: turn }).then(s => {
    eagerDone = true;
    return s;
  });
  await turn();
  first.release();
  for (let i = 0; i < 20; i += 1) await turn();
  assert.equal(eagerDone, false, 'a later run overtook an earlier one');
  wake();
  (await slow).release();
  (await eager).release();
  rmSync(dir, { recursive: true, force: true });
});

test('a holder whose pid now belongs to another process is reclaimed', async () => {
  const dir = tmp();
  writeFileSync(
    path.join(dir, 'slot-0.json'),
    JSON.stringify({ pid: process.pid, start: 'an earlier boot' })
  );
  const r = await acquireSlot({ dir, log() {}, timeoutMs: 5, pollMs: 1 });
  assert.equal(r.timedOut, false);
  r.release();
  rmSync(dir, { recursive: true, force: true });
});

test('releasing twice never frees the next run slot', async () => {
  const dir = tmp();
  const first = await acquireSlot({ dir, log() {} });
  first.release();
  const second = await acquireSlot({ dir, log() {} });
  first.release();
  assert.equal(slotsBusy({ dir }), true);
  second.release();
  rmSync(dir, { recursive: true, force: true });
});

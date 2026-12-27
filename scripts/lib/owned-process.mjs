// Long-running children (app servers, browsers) that never outlive the script
// that started them.
//
// A script that runs `pnpm exec next dev` owns a tree of nine processes and
// about 4 GB once a page has compiled. Signalling the outer pnpm stops none of
// it, and a script killed by a timeout never reaches its `finally`. So each
// child here leads its own process group, and a small shell holds a pipe from
// this process: when this process ends for any reason, SIGKILL included, the
// pipe closes and the shell stops the group.
//
// scripts/owned-process-guard.mjs keeps new scripts on these helpers.

import { spawn } from 'node:child_process';
import { constants } from 'node:os';

const GRACE_MS = 5_000;
const POLL_MS = 50;

// Line one names the group. A second line disarms the watcher; EOF fires it.
const WATCHER = `read -r pgid || exit 0
read -r _ && exit 0
kill -TERM -"$pgid" 2>/dev/null || exit 0
for _ in 1 2 3 4 5; do sleep 1; kill -0 -"$pgid" 2>/dev/null || exit 0; done
kill -KILL -"$pgid" 2>/dev/null`;

/** @type {WeakMap<object, { disarm: () => void, stopping?: Promise<void> }>} */
const owned = new WeakMap();

/** @param {number} ms */
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * @param {number} pid
 * @param {NodeJS.Signals | 0} signal
 * @returns {boolean} false once no live process is left in the group
 */
function signalGroup(pid, signal) {
  try {
    process.kill(-pid, signal);
    return true;
  } catch {
    return false;
  }
}

/**
 * Spawn a command as the leader of its own process group. The whole group
 * stops when the leader exits, when `stopOwned` runs or when this process ends.
 * @param {string} command
 * @param {readonly string[]} args
 * @param {import('node:child_process').SpawnOptions} [options]
 * @returns {import('node:child_process').ChildProcess}
 */
export function spawnOwned(command, args, options = {}) {
  if (process.platform === 'win32')
    throw new Error('spawnOwned needs POSIX process groups');
  // The watcher starts first, so a script killed while its child boots is
  // covered too.
  const watcher = spawn('/bin/sh', ['-c', WATCHER, 'owned-process-watcher'], {
    detached: true,
    stdio: ['pipe', 'ignore', 'ignore'],
  });
  const pipe = /** @type {import('node:net').Socket} */ (watcher.stdin);
  // The watcher must never keep this process alive or fail it.
  watcher.on('error', () => {});
  pipe.on('error', () => {});
  watcher.unref();
  pipe.unref();
  const child = spawn(command, [...args], { ...options, detached: true });
  if (!child.pid) {
    pipe.end(); // the caller's 'error' listener reports the failed spawn
    return child;
  }
  pipe.write(`${child.pid}\n`);
  owned.set(child, { disarm: () => pipe.end('done\n') });
  child.once('exit', () => void stopOwned(child));
  return child;
}

/**
 * Stop a child from `spawnOwned` and everything it started: SIGTERM, then
 * SIGKILL after the grace period. Resolves once the group is gone. Safe to
 * call twice.
 * @param {import('node:child_process').ChildProcess | null | undefined} child
 * @param {{ graceMs?: number }} [options]
 * @returns {Promise<void>}
 */
export function stopOwned(child, { graceMs = GRACE_MS } = {}) {
  const state = child ? owned.get(child) : undefined;
  if (!child?.pid || !state) return Promise.resolve();
  const pid = child.pid;
  state.stopping ??= (async () => {
    for (const [signal, waitMs] of /** @type {const} */ ([
      ['SIGTERM', graceMs],
      ['SIGKILL', GRACE_MS],
    ])) {
      if (!signalGroup(pid, signal)) break;
      const deadline = Date.now() + waitMs;
      while (signalGroup(pid, 0) && Date.now() < deadline) await delay(POLL_MS);
    }
    state.disarm();
  })();
  return state.stopping;
}

const STOP_SIGNALS = /** @type {const} */ (['SIGINT', 'SIGTERM', 'SIGHUP']);

/**
 * Launch a browser, run `use`, and close the browser whether `use` returns,
 * throws or the script is told to stop.
 *
 * Playwright already kills its browser when Node exits. Two cases are left,
 * and both are handled here: an error that is caught and logged while the open
 * browser keeps Node alive, and SIGTERM, on which Playwright closes the
 * browser but lets the script run on.
 * @template {{ close: () => Promise<unknown> }} B
 * @template O
 * @template T
 * @param {{ launch: (options?: O) => Promise<B> }} browserType
 * @param {O} options
 * @param {(browser: B) => Promise<T>} use
 * @returns {Promise<T>}
 */
export async function withBrowser(browserType, options, use) {
  const browser = await browserType.launch(options);
  const close = () =>
    Promise.race([browser.close().catch(() => {}), delay(GRACE_MS)]);
  /** @param {NodeJS.Signals} signal */
  const onSignal = signal =>
    void close().then(() => process.exit(128 + constants.signals[signal]));
  for (const signal of STOP_SIGNALS) process.once(signal, onSignal);
  try {
    return await use(browser);
  } finally {
    for (const signal of STOP_SIGNALS) process.off(signal, onSignal);
    await browser.close();
  }
}

// Explicit handoff only after a successful interaction with the server.
export function releaseOwned(child) {
  owned.get(child).disarm();
  owned.delete(child);
  child.unref();
}

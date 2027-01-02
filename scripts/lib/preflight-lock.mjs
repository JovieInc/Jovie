/**
 * Host-wide preflight slot: only N (default 1) heavy preflights per host at a
 * time. 2026-11-07: 3-4 concurrent preflights drove the Mac to load 34-74 and
 * every one took 10-35 minutes. Waiters print who holds the slot and take it in
 * arrival order (one ticket each in queue/); a dead holder or waiter (pid gone,
 * or reused by another process) is reclaimed. Gem has its own semaphore, so
 * callers skip this there (GEM_TYPECHECK_SLOTS set).
 */
import {
  linkSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { spawnSync } from './child-process.mjs';

export const defaultLockDir = (env = process.env) =>
  path.join(
    env.JOVIE_PREFLIGHT_LOCK_DIR ||
      path.join(homedir(), '.local', 'state', 'jovie-lanes'),
    'preflight-slots'
  );

const alive = pid => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
};

/** When `pid` started, so a reused pid is not its old owner; null if unknown. */
function startOf(pid) {
  if (process.platform === 'linux') {
    try {
      const boot = readFileSync('/proc/sys/kernel/random/boot_id', 'utf8');
      const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
      // Field 22 (starttime), counted after the parenthesised command name.
      const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      return `${boot.trim()}:${fields[19]}`;
    } catch {
      return null;
    }
  }
  const r = spawnSync('ps', ['-o', 'lstart=', '-p', String(pid)], {
    encoding: 'utf8',
    env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' },
  });
  return r.stdout?.trim() || null;
}

const read = file => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};

function isLive(info, isAlive = alive) {
  if (!info || !isAlive(info.pid)) return false;
  const start = info.start && startOf(info.pid);
  return !start || start === info.start;
}

const records = dir => {
  try {
    return readdirSync(dir)
      .filter(n => n.endsWith('.json'))
      .sort();
  } catch {
    return [];
  }
};

/** Live holders. Read-only: only the run whose turn it is clears a stale slot. */
export function holders(dir, isAlive = alive) {
  return records(dir)
    .map(n => path.join(dir, n))
    .map(file => ({ info: read(file), file }))
    .filter(({ info }) => isLive(info, isAlive))
    .map(({ info, file }) => ({ ...info, file }));
}

/** Non-blocking: true when no slot is free (a hook should prefer Gem). */
export function slotsBusy({ dir = defaultLockDir(), slots = 1 } = {}) {
  return holders(dir).length >= slots;
}

let sequence = 0;

/** Create `file` with its full content in one step; false when it exists. */
function createRecord(file, record) {
  const draft = `${file}.${process.pid}-${sequence++}.tmp`;
  try {
    writeFileSync(draft, JSON.stringify(record));
    linkSync(draft, file);
    return true;
  } catch (e) {
    if (e.code === 'EEXIST') return false;
    throw e;
  } finally {
    rmSync(draft, { force: true });
  }
}

/** Remove `file` once, now or at exit, never a later owner's file. */
function removeOnce(file) {
  const remove = () => {
    process.removeListener('exit', remove);
    rmSync(file, { force: true });
  };
  process.once('exit', remove);
  let removed = false;
  return () => {
    if (!removed) remove();
    removed = true;
  };
}

/** True when no live run queued before `ticket`; clears dead tickets. */
function isFirst(queue, ticket) {
  for (const name of records(queue)) {
    if (name >= ticket) break;
    const file = path.join(queue, name);
    if (isLive(read(file))) return false;
    rmSync(file, { force: true });
  }
  return true;
}

function claim(dir, slots, record) {
  for (let i = 0; i < slots; i += 1) {
    const file = path.join(dir, `slot-${i}.json`);
    if (!isLive(read(file))) rmSync(file, { force: true });
    if (createRecord(file, record)) return removeOnce(file);
  }
  return null;
}

/**
 * Wait for a slot, in arrival order. Returns {release, waitedMs}. After
 * `timeoutMs` returns {timedOut:true, holder}: the caller must defer, never
 * start without a slot.
 */
export async function acquireSlot({
  dir = defaultLockDir(),
  slots = 1,
  label = '',
  log = console.error,
  timeoutMs = 20 * 60_000,
  pollMs = 2000,
  pid = process.pid,
  sleep = ms => new Promise(r => setTimeout(r, ms)),
} = {}) {
  const queue = path.join(dir, 'queue');
  mkdirSync(queue, { recursive: true });
  const t0 = Date.now();
  const start = startOf(pid);
  const record = () => ({ pid, start, label, at: new Date().toISOString() });
  const order = [
    String(t0).padStart(15, '0'),
    pid,
    String(sequence++).padStart(6, '0'),
  ];
  const ticket = `${order.join('-')}.json`;
  createRecord(path.join(queue, ticket), record());
  const leaveQueue = removeOnce(path.join(queue, ticket));
  let announced = false;
  try {
    for (;;) {
      const live = holders(dir);
      if (live.length < slots && isFirst(queue, ticket)) {
        const release = claim(dir, slots, record());
        if (release)
          return { release, waitedMs: Date.now() - t0, timedOut: false };
      }
      const h = live[0];
      if (Date.now() - t0 > timeoutMs)
        return {
          release() {},
          waitedMs: Date.now() - t0,
          timedOut: true,
          holder: h,
        };
      if (!announced) {
        log(
          `[preflight] waiting for preflight slot (${live.length}/${slots} busy${h ? `; held by pid ${h.pid}${h.label ? ` ${h.label}` : ''} since ${h.at}` : ''}); one heavy preflight per host, in arrival order`
        );
        announced = true;
      }
      await sleep(pollMs);
    }
  } finally {
    leaveQueue();
  }
}

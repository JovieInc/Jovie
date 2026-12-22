// TLA-ts model: the merge queue's hourly jump budget (compounding PRs).
//
// Mirrors .github/workflows/merge-queue-green-enroll.yml (enroll job:
// readJumpLedger, the `withJump` charge before enqueuePullRequest) and
// scripts/lib/compounding-queue-jump.mjs (compoundingJumpEligible,
// jumpBudgetFromEvents, jumpTicketGranted, jumpKind).
//
// Two enroll runs (A, B) admit compounding PRs concurrently: the workflow's
// concurrency group is per PR, so jump decisions are not serialized. A run
// reads the budget, decides, then charges and enqueues with `jump: true`.
// Runs crash at any step (runner lost, 5-minute timeout). Main merges at any
// time. Time is ticks; WINDOW ticks stand for the rolling hour. A run starts
// and ends inside one tick: the job's 5-minute timeout is far below the hour,
// so time only advances while no run is mid-admission.
//
// LEDGER:
// - "events" (the fix): every charge is an append-only commit status on
//   main's commit of the moment; readers count statuses by their own
//   created_at across main's commits in the window, so a merge hides nothing
//   and two writers never overwrite each other. A capped jump goes ahead only
//   if fewer than MAX_JUMPED charges came before its own (lower status id)
//   in the window before it.
// - "counter-on-main" (before the fix): one `count/max@windowStart` status
//   on main's current SHA, read-modify-written; a merge moves main to a SHA
//   with no status and the count restarts.
// - "counter-durable": the same counter on a SHA that never moves; isolates
//   the read-modify-write and fixed-window defects from the merge reset.
// CHARGE "after" (before the fix) writes the budget after the enqueue
// mutation, so a crash between them leaves the jump uncharged; "before" (the
// fix) charges first: a crash after the charge only over-counts (safe).
// Exempt jumps (security fast track, ci-pin bumps, main-red reverts, forced
// main-red jumps) are charged but never refused, as before the fix; the
// invariant bounds capped jumps only.
//
// Debt (LAGGED_READ): the ticket assumes the read-back sees every charge
// with a lower id. A status read that trails a concurrent run's accepted
// write can let both runs take the last jump. Closing it needs a store with
// compare-and-set (or a second read after a settle delay).
//
// Invariant:
// - atMostMaxJumpsPerHour: no rolling WINDOW holds more than MAX_JUMPED
//   capped jumps.
//
// Constants are rewritten per case by scripts/formal/run-models.mjs.
type Run = 'A' | 'B';
type Pc = 'idle' | 'decided' | 'charged' | 'enqueued';

const LEDGER = 'events' as string;
const CHARGE = 'before' as string;
const TWO_RUNS = true as boolean;
const CRASH = true as boolean;
const EXEMPT = true as boolean;
const MERGES = true as boolean;
const ATTEMPTS_A = 2 as number;
const LAGGED_READ = false as boolean;
const MAX_JUMPED = 2 as number;
const WINDOW = 2 as number;
const T_MAX = 3 as number;

let now = 0;
let merges = 0;
// Counter ledger: the status a reader sees (count and fixed window start).
let count = 0;
let windowStart = 0;
// Events ledger: times of the last MAX_JUMPED charges (any kind), newest first.
let ev1 = -9;
let ev2 = -9;
// Capped jumps that actually happened: the last MAX_JUMPED + 1, newest first.
let j1 = -50;
let j2 = -60;
let j3 = -70;
// Per run: program counter, attempts left, what it read, whether it may jump.
let pcA: Pc = 'idle';
let pcB: Pc = 'idle';
let leftA = ATTEMPTS_A;
let leftB = 1;
let readCountA = 0;
let readStartA = 0;
let readCountB = 0;
let readStartB = 0;
let goA = false;
let goB = false;
let exemptUsed = false;

const pcOf = (r: Run) => (r === 'A' ? pcA : pcB);
const setPc = (r: Run, p: Pc) => {
  if (r === 'A') pcA = p;
  else pcB = p;
};

// The counter as readJumpBudgetFromStatus saw it: a fixed window that resets.
const liveCount = () => (now - windowStart >= WINDOW ? 0 : count);
const liveStart = () => (now - windowStart >= WINDOW ? now : windowStart);
// Charges in the rolling window ending now (events ledger).
const eventsInWindow = () =>
  (ev1 > now - WINDOW ? 1 : 0) + (ev2 > now - WINDOW ? 1 : 0);

const recordJump = () => {
  j3 = j2;
  j2 = j1;
  j1 = now;
};
const appendEvent = () => {
  ev2 = ev1;
  ev1 = now;
};
// The counter write: read-modify-write from what this run read.
const writeCounter = (r: Run) => {
  const c = r === 'A' ? readCountA : readCountB;
  const s = r === 'A' ? readStartA : readStartB;
  count = c + 1;
  windowStart = s;
};

export const tick = () => {
  if (now >= T_MAX || pcA !== 'idle' || pcB !== 'idle') return;
  now += 1;
};

// A merge to main: the counter status stays on the old SHA. The events
// ledger reads every main commit in the window, so a merge changes nothing
// it sees (no-op there, which keeps the state space small).
export const merge = () => {
  if (!MERGES || merges >= 2 || LEDGER !== 'counter-on-main') return;
  merges += 1;
  count = 0;
  windowStart = now;
};

// Read the budget and decide eligibility (compoundingJumpEligible).
export const decide = (r: Run) => {
  if (r === 'B' && !TWO_RUNS) return;
  if (pcOf(r) !== 'idle' || (r === 'A' ? leftA : leftB) <= 0) return;
  if (r === 'A') leftA -= 1;
  else leftB -= 1;
  const c = LEDGER === 'events' ? eventsInWindow() : liveCount();
  if (LEDGER !== 'events' && r === 'A') {
    readCountA = liveCount();
    readStartA = liveStart();
  } else if (LEDGER !== 'events') {
    readCountB = liveCount();
    readStartB = liveStart();
  }
  if (c >= MAX_JUMPED) return; // jump-cap-exhausted: tail-admit, no jump
  setPc(r, 'decided');
};

// Charge before the enqueue (the fix) and, for events, read the ticket back.
export const charge = (r: Run) => {
  if (pcOf(r) !== 'decided' || CHARGE !== 'before') return;
  let go = true;
  if (LEDGER === 'events') {
    // Charges with a lower id, in the window. LAGGED_READ: GitHub's status
    // read can trail an accepted write (the workflow notes this for failure
    // holds), so the newest other charge may be missing from the read-back.
    const lag = LAGGED_READ && ev1 > now - WINDOW ? 1 : 0;
    go = eventsInWindow() - lag < MAX_JUMPED;
    appendEvent();
  } else {
    writeCounter(r);
  }
  if (r === 'A') goA = go;
  else goB = go;
  setPc(r, 'charged');
};

// enqueuePullRequest with jump: true (or at the tail when the ticket was lost).
export const enqueue = (r: Run) => {
  const p = pcOf(r);
  const ready = CHARGE === 'before' ? p === 'charged' : p === 'decided';
  if (!ready) return;
  const go = CHARGE === 'before' ? (r === 'A' ? goA : goB) : true;
  if (go) recordJump();
  setPc(r, CHARGE === 'before' ? 'idle' : 'enqueued');
};

// Before the fix: the budget write after the enqueue mutation.
export const chargeAfter = (r: Run) => {
  if (CHARGE !== 'after' || pcOf(r) !== 'enqueued') return;
  if (LEDGER === 'events') appendEvent();
  else writeCounter(r);
  setPc(r, 'idle');
};

// The runner dies at any step; what it already wrote stays written.
export const crash = (r: Run) => {
  if (!CRASH) return;
  const p = pcOf(r);
  if (p === 'idle') return;
  setPc(r, 'idle');
};

// One exempt (security) jump: charged, never refused, not capped.
export const securityJump = () => {
  if (!EXEMPT || exemptUsed) return;
  exemptUsed = true;
  if (LEDGER === 'events') appendEvent();
  else {
    count = liveCount() + 1;
    windowStart = liveStart();
  }
};

// The oldest of the last MAX_JUMPED + 1 capped jumps is outside the window
// that ends at the newest (checked after every jump, so every window).
export const atMostMaxJumpsPerHour = () => j3 <= j1 - WINDOW;

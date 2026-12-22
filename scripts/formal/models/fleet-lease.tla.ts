// TLA-ts model: external agent leases on one Linear issue.
//
// Mirrors scripts/lanes/fleet_ledger.py external_claim() / external_heartbeat()
// / external_release() / external_active() (`<state>/fleet-claims/<IDENT>.json`).
// Two sessions (A, B) claim, renew and release the same issue while time
// passes (tick) and a lease lapses after TTL ticks without a heartbeat.
//
// Before the fix claim flocked the data file's inode and rewrote it in place,
// heartbeat read-checked without a lock and renamed a new inode into place, and
// release read-checked without a lock and unlinked. Each was two steps (begin
// reads, end writes) that other steps could interleave; a claim's write landed
// only if the inode it locked was still the file, but it reported success
// either way. SIDECAR_LOCK makes all three one atomic step under a stable
// `<IDENT>.json.lock`. EPOCH_TOKEN makes claim return an epoch token that
// heartbeat and release must match, and refuses a heartbeat on a lapsed lease.
//
// SAME_NAME: both sessions use one agent name (e.g. two Hyperagent threads),
// so the name alone cannot tell them apart. RECLAIM_ONLY_AFTER_EXPIRY limits
// the scenario to a session that claims only once the other's lease lapsed (a
// restarted thread); without it a same-name claim while live refreshes and
// shares the lease, which is the documented tokenless CLI contract (debt).
// LANE_ACTOR adds a lane that takes the issue once no external claim is live
// (held_back_issues) without writing an external claim (debt).
//
// Invariants:
// - atMostOneLiveHolder: at most one party believes it holds a live lease
//   (a session whose last successful claim/heartbeat is younger than TTL, or a
//   lane run that took the issue).
// - staleHolderNeverWrites: no heartbeat or release from a session whose epoch
//   was superseded ever lands.
//
// Constants are rewritten per case by scripts/formal/run-models.mjs.
type S = 'A' | 'B';
type Step = 'none' | 'claim' | 'heartbeat' | 'release';

const SIDECAR_LOCK = true;
const EPOCH_TOKEN = true;
const SAME_NAME = false;
const RECLAIM_ONLY_AFTER_EXPIRY = true;
const LANE_ACTOR = false;
const TTL = 2;
const MAX_TIME = 3;
const MAX_OPS = 6; // claims + heartbeats + releases, so repeated renewals stay finite

let now = 0;
// The data file: owner name ('' = no file), epoch, last heartbeat, inode.
let fOwner = '';
let fEpoch = 0;
let fHb = 0;
let inode = 1;
// Each session's view: holds, its epoch token, the time of its last success.
let hasA = false;
let hasB = false;
let tokA = 0;
let tokB = 0;
let hbA = 0;
let hbB = 0;
// Two-step operations before the fix: what began, and what it read.
let stepA: Step = 'none';
let stepB: Step = 'none';
let lockedA = 0; // the inode a claim locked
let lockedB = 0;
let ops = 0;
let laneHolds = false;
let staleWrite = false;

const nameOf = (s: S) => (SAME_NAME ? 'X' : s);
const has = (s: S) => (s === 'A' ? hasA : hasB);
const tok = (s: S) => (s === 'A' ? tokA : tokB);
const stepOf = (s: S) => (s === 'A' ? stepA : stepB);
const setStep = (s: S, v: Step) => {
  if (s === 'A') stepA = v;
  else stepB = v;
};
const fileLive = () => fOwner !== '' && now - fHb < TTL;
const believesLive = (s: S) => has(s) && now - (s === 'A' ? hbA : hbB) < TTL;
const succeed = (s: S, epoch: number) => {
  if (s === 'A') {
    hasA = true;
    tokA = epoch;
    hbA = now;
  } else {
    hasB = true;
    tokB = epoch;
    hbB = now;
  }
};
const drop = (s: S) => {
  if (s === 'A') hasA = false;
  else hasB = false;
};
// Whether s is the holder by the check the code makes.
const holderCheck = (s: S) =>
  fOwner === nameOf(s) && (!EPOCH_TOKEN || fEpoch === tok(s));
const otherSession = (s: S): S => (s === 'A' ? 'B' : 'A');
const spend = () => {
  if (ops >= MAX_OPS) return false;
  ops += 1;
  return true;
};

export const tick = () => {
  if (now >= MAX_TIME) return;
  now += 1;
};

// external_claim
export const claim = (s: S) => {
  if (stepOf(s) !== 'none' || has(s)) return;
  if (SAME_NAME && RECLAIM_ONLY_AFTER_EXPIRY && believesLive(otherSession(s)))
    return;
  if (!spend()) return;
  const live = fileLive();
  if (live && fOwner !== nameOf(s)) return; // another agent holds it
  if (SIDECAR_LOCK) {
    // a same-name claim while live refreshes and shares the epoch
    const epoch = live ? fEpoch : fEpoch + 1;
    fOwner = nameOf(s);
    fEpoch = epoch;
    fHb = now; // atomic replace (inodes do not matter under the sidecar lock)
    succeed(s, epoch);
    return;
  }
  // before: flock the current inode, read; the write comes in claimEnd
  const otherLocked =
    stepOf(otherSession(s)) === 'claim' &&
    (s === 'A' ? lockedB : lockedA) === inode;
  if (otherLocked) return; // blocks on the same inode
  if (s === 'A') lockedA = inode;
  else lockedB = inode;
  setStep(s, 'claim');
};

export const claimEnd = (s: S) => {
  if (SIDECAR_LOCK || stepOf(s) !== 'claim') return;
  const locked = s === 'A' ? lockedA : lockedB;
  const epoch = fOwner === nameOf(s) && fileLive() ? fEpoch : fEpoch + 1;
  if (locked === inode) {
    // in place: same inode
    fOwner = nameOf(s);
    fEpoch = epoch;
    fHb = now;
  } // else it wrote into an inode that is no longer the file, and still says yes
  succeed(s, epoch);
  setStep(s, 'none');
  if (s === 'A') lockedA = 0;
  else lockedB = 0;
};

// external_heartbeat
export const heartbeat = (s: S) => {
  if (stepOf(s) !== 'none' || !has(s) || !spend()) return;
  if (SIDECAR_LOCK) {
    if (!holderCheck(s) || (EPOCH_TOKEN && !fileLive())) {
      drop(s);
      return;
    }
    fHb = now;
    succeed(s, fEpoch);
    return;
  }
  if (!holderCheck(s)) {
    drop(s);
    return;
  }
  setStep(s, 'heartbeat'); // read the file; the rename comes in heartbeatEnd
};

export const heartbeatEnd = (s: S) => {
  if (SIDECAR_LOCK || stepOf(s) !== 'heartbeat') return;
  if (fEpoch !== tok(s) || fOwner !== nameOf(s)) staleWrite = true;
  // atomic_write of what it read: its own owner and epoch, fresh heartbeat
  fOwner = nameOf(s);
  fEpoch = tok(s);
  fHb = now;
  inode += 1;
  succeed(s, tok(s));
  setStep(s, 'none');
};

// external_release
export const release = (s: S) => {
  if (stepOf(s) !== 'none' || !has(s) || !spend()) return;
  if (SIDECAR_LOCK) {
    if (holderCheck(s)) fOwner = '';
    drop(s);
    return;
  }
  if (!holderCheck(s)) {
    drop(s);
    return;
  }
  setStep(s, 'release');
};

export const releaseEnd = (s: S) => {
  if (SIDECAR_LOCK || stepOf(s) !== 'release') return;
  if (fOwner !== '' && (fEpoch !== tok(s) || fOwner !== nameOf(s)))
    staleWrite = true;
  fOwner = ''; // unlink, whoever holds it now
  inode += 1;
  drop(s);
  setStep(s, 'none');
};

// held_back_issues: a lane takes an issue with no live external claim.
export const laneTake = () => {
  if (!LANE_ACTOR || laneHolds || fileLive()) return;
  laneHolds = true;
};

export const atMostOneLiveHolder = () =>
  [believesLive('A'), believesLive('B'), laneHolds].filter(x => x).length <= 1;
export const staleHolderNeverWrites = () => !staleWrite;

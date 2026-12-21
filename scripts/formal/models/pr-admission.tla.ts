// TLA-ts model: claims that admit work across processes and hosts.
//
// MODE "pr-open": two pr-open publications race for one Linear key (or one
// marketing claim key). Mirrors scripts/lanes/pr_wip.py admit() / main() /
// recheck() / safe_inventory(), scripts/lanes/linear_claim.py refusal() /
// holder_inventory() / duplicate_of(), and scripts/lib/pr-wip-gate.mjs
// wipAdmission() / postCreateRecheck(). A publication reads the open-PR holders
// of its key (admit), then opens the PR (create), then re-reads (recheck)
// and closes itself if an older PR holds the key. Reads can fail (unreadable)
// or the Python gate can crash; GitHub's search indexes a new PR's body late
// (index), so a PR whose key sits only in its body marker is invisible to the
// search until then. RECENT_BODIES is the newest-30 body read that covers it.
//
// MODE "fix-claim": two lane hosts race to fix (or gate) one PR head. Mirrors
// scripts/lanes/lane_runner.py claimed_elsewhere() / post_claim(),
// scripts/lanes/pr_events.py claim_active() / claim_standing() and
// scripts/lanes/repair_budget.py refuse_claim(). A host checks for a live
// foreign claim and counts the head's fix claims (check), posts a claim
// comment (post, which can fail), re-reads and keeps only the earliest live
// claim within the head's budget (reread), fixes, and finishes without moving
// the head (a failed repair). A claim expires after its TTL; LIVE_BEYOND_TTL
// says whether it can expire while its host is still fixing (it can: the
// agent timeout is 5400 s, the claim TTL 3600 s, and nothing renews it).
//
// Invariants:
// - noAdmitOnUnknown: no publication is admitted on an unreadable holder read
//   or a crashed gate (nothing fails open; it refuses retryably).
// - readableInventoryNeverUnverified: a successful read of an empty repo is a
//   known empty inventory, never an "unverified" refusal (no wedge).
// - oneOpenPrPerKey: once both publications settle, at most one PR is open on
//   the key.
// - oneFixerPerHead: at most one host fixes the head at a time.
// - fixAttemptsWithinBudget: the head takes at most CAP fix attempts.
// - unknownNeverClaims: no host fixes on a claim it could not read back, or
//   whose post failed.
//
// Constants are rewritten per case by scripts/formal/run-models.mjs.
type Mode = 'pr-open' | 'fix-claim';
type P = 'A' | 'B';
type Phase = 'idle' | 'admitted' | 'open' | 'done' | 'refused';
type HostPhase = 'idle' | 'checked' | 'posted' | 'fixing';

const MODE = 'pr-open' as Mode;
// pr-open
const FAIL_CLOSED_PY = true; // pr_wip.admit: prs None refuses (claim-key-unverified)
const FAIL_CLOSED_GATE = true; // pr-wip-gate: a crash or garbage refuses a claim
const EMPTY_IS_UNKNOWN = false; // pre-fix safe_inventory: [] -> None
const POST_CREATE_RECHECK = true;
const RECHECK_GIVES_UP = false; // postCreateRecheck stops after its retries
const RECENT_BODIES = true;
const KEY_IN_BODY_ONLY = true; // --linear-key with no key in branch or title
const EMPTY_REPO = false; // the repo has no other open PRs at all
const MAX_FAILS = 1;
// fix-claim
const REREAD_WINNER = true; // post, re-read, earliest live claim wins
const POST_CHECKED = true; // a failed claim post is not a claim
const CAP_IN_REREAD = true; // the budget is checked on the re-read, not only before posting
const UNREADABLE_COUNT_REFUSES = true;
const LIVE_BEYOND_TTL = false;
const CAP = 2; // REPAIR_CLAIMS_PER_HEAD is 3; 2 keeps the run small and still shows overruns
const MAX_ATTEMPTS = 3;

// ---------------------------------------------------------------- pr-open
let phaseA: Phase = 'idle';
let phaseB: Phase = 'idle';
let prA = 0; // PR number, 0 = none
let prB = 0;
let openA = false;
let openB = false;
let indexedA = false;
let indexedB = false;
let nextPr = 1;
let fails = 0;
let admittedOnUnknown = false;
let unverifiedAfterRead = false;

const phaseOf = (p: P) => (p === 'A' ? phaseA : phaseB);
const setPhase = (p: P, v: Phase) => {
  if (p === 'A') phaseA = v;
  else phaseB = v;
};
const other = (p: P): P => (p === 'A' ? 'B' : 'A');
const isOpen = (p: P) => (p === 'A' ? openA : openB);
const prOf = (p: P) => (p === 'A' ? prA : prB);
// Whether a read sees p's PR as a holder of the key.
const visible = (p: P) =>
  isOpen(p) &&
  (!KEY_IN_BODY_ONLY || RECENT_BODIES || (p === 'A' ? indexedA : indexedB));

// read: 'ok', 'unreadable' (prs None) or 'crash' (the Python gate died).
export const admit = (p: P, read: 'ok' | 'unreadable' | 'crash') => {
  if (MODE !== 'pr-open' || phaseOf(p) !== 'idle') return;
  if (read !== 'ok') {
    if (fails >= MAX_FAILS) return;
    fails += 1;
    const closed = read === 'crash' ? FAIL_CLOSED_GATE : FAIL_CLOSED_PY;
    if (closed) return; // retryable refusal: stays idle and may try again
    admittedOnUnknown = true;
    setPhase(p, 'admitted');
    return;
  }
  if (EMPTY_REPO && !isOpen(other(p)) && EMPTY_IS_UNKNOWN) {
    // safe_inventory turned a readable [] into None
    if (FAIL_CLOSED_PY) {
      unverifiedAfterRead = true;
      return;
    }
    admittedOnUnknown = true;
    setPhase(p, 'admitted');
    return;
  }
  setPhase(p, visible(other(p)) ? 'refused' : 'admitted');
};

export const create = (p: P) => {
  if (MODE !== 'pr-open' || phaseOf(p) !== 'admitted') return;
  if (p === 'A') {
    prA = nextPr;
    openA = true;
  } else {
    prB = nextPr;
    openB = true;
  }
  nextPr += 1;
  setPhase(p, POST_CREATE_RECHECK ? 'open' : 'done');
};

export const index = (p: P) => {
  if (MODE !== 'pr-open' || !isOpen(p)) return;
  if (p === 'A') indexedA = true;
  else indexedB = true;
};

export const recheck = (p: P, ok: boolean) => {
  if (MODE !== 'pr-open' || phaseOf(p) !== 'open') return;
  if (!ok) {
    if (fails >= MAX_FAILS) return;
    fails += 1;
    if (RECHECK_GIVES_UP) setPhase(p, 'done'); // stays open, unverified
    return; // otherwise it retries
  }
  const q = other(p);
  if (visible(q) && prOf(q) < prOf(p)) {
    if (p === 'A') openA = false;
    else openB = false;
  }
  setPhase(p, 'done');
};

const settled = (v: Phase) => v === 'done' || v === 'refused';

// ---------------------------------------------------------------- fix-claim
// Claim comments in comment-id order.
let claims: Array<[P, boolean, boolean]> = []; // [host, expired, deleted]
let hostA: HostPhase = 'idle';
let hostB: HostPhase = 'idle';
let mineA = -1; // index of the host's own claim comment
let mineB = -1;
let attempts = 0;
let blindFix = false;
let readFails = 0;

const hostOf = (h: P) => (h === 'A' ? hostA : hostB);
const setHost = (h: P, v: HostPhase) => {
  if (h === 'A') hostA = v;
  else hostB = v;
};
const liveForeign = (h: P, before: number) =>
  claims.some((c, i) => i < before && c[0] !== h && !c[1] && !c[2]);
const counted = (upto: number) =>
  claims.filter((c, i) => i < upto && !c[2]).length;

export const check = (h: P, readable: boolean) => {
  if (MODE !== 'fix-claim' || hostOf(h) !== 'idle') return;
  if (attempts >= MAX_ATTEMPTS || claims.length >= 4) return;
  // claimed_elsewhere: an unreadable claim read blocks (claim_active).
  if (liveForeign(h, claims.length)) return;
  if (!readable) {
    if (readFails >= MAX_FAILS) return;
    readFails += 1;
    if (UNREADABLE_COUNT_REFUSES) return;
    setHost(h, 'checked'); // pre-fix: an unreadable count read as 0
    return;
  }
  const n = counted(claims.length);
  if (n >= CAP) return; // refuse_claim: the head's budget is spent
  setHost(h, 'checked'); // the count it saw can be stale by the time it posts
};

export const post = (h: P, ok: boolean) => {
  if (MODE !== 'fix-claim' || hostOf(h) !== 'checked') return;
  if (!ok) {
    if (POST_CHECKED) {
      setHost(h, 'idle');
      return;
    }
    // the comment never posted, but the host goes on as if it had
    if (!REREAD_WINNER) {
      blindFix = true;
      attempts += 1;
      setHost(h, 'fixing');
      return;
    }
    // a re-read cannot find a claim that never posted
    setHost(h, 'idle');
    return;
  }
  claims = [...claims, [h, false, false]];
  if (h === 'A') mineA = claims.length - 1;
  else mineB = claims.length - 1;
  if (REREAD_WINNER) {
    setHost(h, 'posted');
    return;
  }
  attempts += 1;
  setHost(h, 'fixing');
};

const dropMine = (h: P) => {
  const mine = h === 'A' ? mineA : mineB;
  claims = claims.map((c, i) => (i === mine ? [c[0], c[1], true] : c));
};

export const reread = (h: P, readable: boolean) => {
  if (MODE !== 'fix-claim' || hostOf(h) !== 'posted') return;
  if (!readable) {
    if (readFails >= MAX_FAILS) return;
    readFails += 1;
    setHost(h, 'idle'); // unverified: yields, its comment stays (blocks, never doubles)
    return;
  }
  const mine = h === 'A' ? mineA : mineB;
  const overBudget = CAP_IN_REREAD && counted(mine + 1) > CAP;
  if (liveForeign(h, mine) || overBudget) {
    dropMine(h);
    setHost(h, 'idle');
    return;
  }
  attempts += 1;
  setHost(h, 'fixing');
};

// A failed repair: the head does not move, so the head's claims stay counted.
export const finish = (h: P) => {
  if (MODE !== 'fix-claim' || hostOf(h) !== 'fixing') return;
  setHost(h, 'idle');
};

export const expire = (i: 0 | 1 | 2 | 3) => {
  if (MODE !== 'fix-claim' || i >= claims.length) return;
  const c = claims[i];
  if (c[1] || c[2]) return;
  const own = (c[0] === 'A' ? mineA : mineB) === i;
  // The re-read runs seconds after the post, far inside the TTL.
  if (own && hostOf(c[0]) === 'posted') return;
  if (own && hostOf(c[0]) === 'fixing' && !LIVE_BEYOND_TTL) return;
  claims = claims.map((x, j) => (j === i ? [x[0], true, x[2]] : x));
};

export const noAdmitOnUnknown = () => !admittedOnUnknown;
export const readableInventoryNeverUnverified = () => !unverifiedAfterRead;
export const oneOpenPrPerKey = () =>
  !(settled(phaseA) && settled(phaseB)) || !(openA && openB);
export const oneFixerPerHead = () =>
  !(hostA === 'fixing' && hostB === 'fixing');
export const fixAttemptsWithinBudget = () => attempts <= CAP;
export const unknownNeverClaims = () => !blindFix;

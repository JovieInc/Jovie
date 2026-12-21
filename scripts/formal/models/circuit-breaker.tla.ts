// TLA-ts model: the per-flow circuit breaker (JOV-16646, "first failure
// pauses runs on that flow, one repair job, resume after merge").
//
// Mirrors scripts/ovie-factory/circuit-breaker.mts: apply() and reduce() (the
// reducer over the append-only ledger), gate(), record() / readLedger() (the
// JSONL ledger), deployContains() + gitIsAncestor (the `record` CLI fills a
// deploy's `includes`), and the `act` loop that files the repair through
// fileOrComment() in scripts/ovie-factory/linear-incident.mts.
//
// One flow. Failures happen at any time; two `act` runs may file the repair
// concurrently (search by title, then create); the repair merges, later
// commits land on main, and a deploy ships whatever main's head is then. A
// writer may die mid-row, leaving a torn line with no newline. A deploy's
// `at` may come from a clock behind the merge's.
//
// Fixed behaviour (constants at their defaults):
// - EXACT_SHA false: a deploy resumes the flow when its SHA contains the
//   repair merge (before: only when it equals it, so a deploy of a later main
//   HEAD never resumed the flow).
// - ORDER_AT false: the reducer applies events in ledger order (before: it
//   re-sorted by each recorder's clock, so a skewed deploy sorted before the
//   merge and was ignored).
// - NEWLINE_GUARD true: record() starts a new line after a torn row (before:
//   the next event was glued onto the torn row and lost with it).
// - IDEMPOTENT true: every repair has a per-trip idempotency key mapped to the
//   Linear issue id, so two racing `act` runs file one issue (before: both
//   searched, both created).
//
// Debt:
// - WIRED false: nothing in the repos records failures or deploys, or calls
//   gate (only the tests and the CLI): every failure is dropped (JOV-17618).
// - SHARED_LEDGER false: the ledger defaults to a per-host file, so a failure
//   recorded on one host never pauses runs on another (JOV-17618).
//
// Invariants:
// - oneRepairPerTrip: at most one repair issue per time the flow tripped.
// - failureNeverDropped: every failure that happened reached the reducer.
// - mergedDeployedRepairResumes: once a deploy containing the repair merge is
//   recorded, the flow is no longer waiting for a deploy.
// - noRunAgainstKnownFailure: no run starts on a flow after a failure was
//   recorded, until the breaker closes.
//
// Constants are rewritten per case by scripts/formal/run-models.mjs.
type Act = 'A' | 'B';
type Phase = 'closed' | 'open' | 'half_open';
type ActPc = 'idle' | 'read' | 'create' | 'comment';

const EXACT_SHA = false;
const ORDER_AT = false;
const NEWLINE_GUARD = true;
const IDEMPOTENT = true;
const TWO_ACTS = true;
const TORN = true;
const WIRED = true;
const SHARED_LEDGER = true;
const MAX_FAILURES = 2;

let phase: Phase = 'closed';
let trips = 0;
let issues = 0; // Linear issues filed for repairs, all trips
let issueOpen = false; // an open repair issue exists in Linear for this trip
let issueRecorded = false; // repair_filed reached the reducer (s.issue)
let failures = 0;
let lostFailures = 0;
let torn = false; // the ledger ends in a torn row with no newline
let tornUsed = false;
let head = 0; // main's head commit number
let repairSha = -1; // the repair's merge commit (s.sha)
let deployedAt = false; // s.deployedAt
let deployOfRepairRecorded = false;
let failingUnseen = false; // a failure recorded only in another host's ledger
let ranAgainstFailure = false;
let pcA: ActPc = 'idle';
let pcB: ActPc = 'idle';
let tripA = 0; // the trip each act run read (its key: surface + trip start)
let tripB = 0;
let keyed1 = false; // a Linear issue holds trip 1's / trip 2's key
let keyed2 = false;

const pcOf = (a: Act) => (a === 'A' ? pcA : pcB);
const setPc = (a: Act, p: ActPc) => {
  if (a === 'A') pcA = p;
  else pcB = p;
};

// record(): an append after a torn row lands only with the newline guard.
const lands = () => {
  if (!torn) return true;
  torn = false; // the glued row now ends in a newline, and is unreadable
  return NEWLINE_GUARD;
};

const leaveHalfOpen = () => {
  repairSha = -1;
  deployedAt = false;
  deployOfRepairRecorded = false;
};

// A writer dies mid-row once.
export const tornWrite = () => {
  if (!TORN || tornUsed) return;
  tornUsed = true;
  torn = true;
};

// The flow fails; the trip source records a failure event.
export const fail = () => {
  if (failures >= MAX_FAILURES) return;
  failures += 1;
  if (!WIRED) {
    lostFailures += 1;
    return;
  }
  if (!lands()) {
    lostFailures += 1;
    return;
  }
  if (phase === 'closed') {
    phase = 'open';
    trips += 1;
    issueOpen = false;
    issueRecorded = false;
  } else if (phase === 'half_open') {
    phase = 'open';
    leaveHalfOpen();
  }
};

// The same failure seen by a runner on another host.
export const failElsewhere = () => {
  if (failures >= MAX_FAILURES || !WIRED) return;
  if (SHARED_LEDGER) {
    fail();
    return;
  }
  failures += 1;
  failingUnseen = true;
};

// An internal run asks gate() before it starts.
export const runFlow = () => {
  if (phase !== 'closed') return; // gate: breaker open, run blocked
  if (failingUnseen) ranAgainstFailure = true;
};

// act: reduce the ledger; the open flow has no repair issue yet.
export const actRead = (a: Act) => {
  if (a === 'B' && !TWO_ACTS) return;
  if (pcOf(a) !== 'idle' || phase === 'closed' || issueRecorded) return;
  if (a === 'A') tripA = trips;
  else tripB = trips;
  setPc(a, 'read');
};

// fileOrComment: search open issues by title.
export const actSearch = (a: Act) => {
  if (pcOf(a) !== 'read') return;
  setPc(a, issueOpen ? 'comment' : 'create');
};

const recordFiled = () => {
  if (lands() && phase !== 'closed') issueRecorded = true;
};

export const actCreate = (a: Act) => {
  if (pcOf(a) !== 'create') return;
  // With a key: Linear refuses a second issue with the same id; the loser
  // reads the winner back (even after that trip closed: a stale run).
  const trip = a === 'A' ? tripA : tripB;
  const keyed = trip === 1 ? keyed1 : keyed2;
  if (!(IDEMPOTENT && keyed)) {
    issues += 1;
    if (trip === trips) issueOpen = true;
  }
  if (trip === 1) keyed1 = true;
  else keyed2 = true;
  if (trip === trips) recordFiled();
  setPc(a, 'idle');
};

export const actComment = (a: Act) => {
  if (pcOf(a) !== 'comment') return;
  recordFiled();
  setPc(a, 'idle');
};

// The repair PR merges: repair_merged with its merge SHA.
export const repairMerge = () => {
  if (phase !== 'open' || !issueOpen || head >= 3) return;
  head += 1;
  if (!lands()) return;
  phase = 'half_open';
  repairSha = head;
  deployedAt = false;
  deployOfRepairRecorded = false;
};

// Unrelated work lands on main after the repair.
export const laterMerge = () => {
  if (head >= 3) return;
  head += 1;
};

// A deploy ships main's head; `skewed`: its clock is behind the merge's.
export const deploy = (skewed: boolean) => {
  if (!lands()) return;
  if (phase !== 'half_open') return;
  const contains = head >= repairSha;
  if (contains) deployOfRepairRecorded = true;
  const matches = EXACT_SHA ? head === repairSha : contains;
  // Sorted by `at`, a skewed deploy is applied before the merge: ignored.
  if (matches && !(ORDER_AT && skewed)) deployedAt = true;
};

// One probe run after the deploy passes with the flow quiet: closed.
export const probe = () => {
  if (phase !== 'half_open' || !deployedAt) return;
  if (!lands()) return;
  phase = 'closed';
  issueOpen = false; // the repair issue is done
  issueRecorded = false;
  failingUnseen = false;
  leaveHalfOpen();
};

export const oneRepairPerTrip = () => issues <= trips;
export const failureNeverDropped = () => lostFailures === 0;
export const mergedDeployedRepairResumes = () =>
  !(phase === 'half_open' && deployOfRepairRecorded && !deployedAt);
export const noRunAgainstKnownFailure = () => !ranAgainstFailure;

// TLA-ts model: the billing-status Redis cache against Stripe webhook writes.
//
// Mirrors (apps/web/):
// - app/api/billing/status/route.ts GET: read the cache generation, read the
//   billing row (getUserBillingInfo), then a fire-and-forget SET of the
//   snapshot tagged with that generation (writeGenerationTaggedBillingStatus).
//   On a billing-read outage it serves the cached snapshot
//   (readCurrentCachedBillingStatus).
// - lib/entitlements/tasks-gate.ts resolveTasksWorkspaceMountAccess trusts the
//   same cached isPro when entitlements are 'unavailable'.
// - lib/stripe/webhooks/utils.ts invalidateBillingCache, called by every
//   webhook handler after its billing write commits: bump the generation
//   (INCR), then DEL the snapshot.
// - lib/entitlements/billing-status-cache-generation.ts: a reader serves a
//   snapshot only while its tag equals the current generation.
//
// Two GET requests and two webhook writes interleave freely; a GET can be slow
// (its SET lands after a webhook's DEL). One outage read happens at any point.
// Not modelled: snapshot TTL expiry (it only removes entries), and the
// generation key's own TTL (3 h), which is longer than
// the snapshot TTL (1 h) plus a request, so a snapshot tagged before a bump
// always expires before the generation key could reset.
//
// FENCED=false is the pre-fix behaviour (no generation: GET writes untagged,
// webhook only DELs, readers serve whatever is cached). GEN_BEFORE_ENTRY=true
// reads the generation before the snapshot (as Promise.all could), which a
// bump between the two reads defeats.
//
// Invariant:
// - cachedEntitlementNotOlderThanInvalidatedWrite: a snapshot served from the
//   cache is never older than the newest billing write whose invalidation has
//   run (the window between a write's commit and its own invalidation is
//   inherent and allowed).
//
// Constants are rewritten per case by scripts/formal/run-models.mjs.
type G = 0 | 1;
type GetPc = 'idle' | 'genRead' | 'dbRead' | 'done';
type HookPc = 'idle' | 'committed' | 'bumped';

const FENCED = true;
const GEN_BEFORE_ENTRY = false;
const MAX_WEBHOOKS = 2;

// users row (billingVersion stands for "which write is this snapshot of")
let dbVersion = 1;
// Redis
let entryPresent = false;
let entryVersion = 0;
let entryGen = 0;
let generation = 0;
// newest write whose invalidation has completed (the initial state counts)
let invalidatedVersion = 1;
// GET requests
let get0: GetPc = 'idle';
let get1: GetPc = 'idle';
let genSeen0 = 0;
let genSeen1 = 0;
let versionSeen0 = 0;
let versionSeen1 = 0;
// webhook in flight
let hook: HookPc = 'idle';
let hookVersion = 0;
let webhooks = 0;
let servedStale = false;
// outage reader
type ReaderPc = 'idle' | 'entryRead';
let reader: ReaderPc = 'idle';
let readerRuns = 0;
let seenEntryVersion = 0;
let seenEntryGen = 0;
let genAtStart = 0;

const pcOf = (g: G) => (g === 0 ? get0 : get1);
const setPc = (g: G, p: GetPc) => {
  if (g === 0) get0 = p;
  else get1 = p;
};

// GET step 1: read the generation before the billing row.
export const getReadGeneration = (g: G) => {
  if (pcOf(g) !== 'idle') return;
  if (g === 0) genSeen0 = generation;
  else genSeen1 = generation;
  setPc(g, 'genRead');
};

// GET step 2: read the committed billing row.
export const getReadBilling = (g: G) => {
  if (pcOf(g) !== 'genRead') return;
  if (g === 0) versionSeen0 = dbVersion;
  else versionSeen1 = dbVersion;
  setPc(g, 'dbRead');
};

// GET step 3: the fire-and-forget SET lands, possibly much later.
export const getWriteCache = (g: G) => {
  if (pcOf(g) !== 'dbRead') return;
  entryPresent = true;
  entryVersion = g === 0 ? versionSeen0 : versionSeen1;
  entryGen = FENCED ? (g === 0 ? genSeen0 : genSeen1) : 0;
  setPc(g, 'done');
};

// A webhook handler commits a billing write.
export const webhookCommit = () => {
  if (hook !== 'idle' || webhooks >= MAX_WEBHOOKS) return;
  webhooks += 1;
  dbVersion += 1;
  hookVersion = dbVersion;
  hook = 'committed';
};

// invalidateBillingCache: INCR the generation (fenced only)...
export const webhookBump = () => {
  if (hook !== 'committed') return;
  if (FENCED) generation += 1;
  hook = 'bumped';
};

// ...then DEL the snapshot.
export const webhookDelete = () => {
  if (hook !== 'bumped') return;
  entryPresent = false;
  if (hookVersion > invalidatedVersion) invalidatedVersion = hookVersion;
  hook = 'idle';
};

// Billing-read outage: the status route / Tasks gate serves the cache.
// readCurrentCachedBillingStatus reads the snapshot, then the generation
// (two Redis calls; anything can land in between).
export const outageReadEntry = () => {
  if (reader !== 'idle' || readerRuns >= 1) return;
  readerRuns += 1;
  if (!entryPresent) return;
  seenEntryVersion = entryVersion;
  seenEntryGen = entryGen;
  reader = 'entryRead';
};

export const outageReadGeneration = () => {
  if (reader !== 'entryRead') return;
  reader = 'idle';
  if (FENCED && seenEntryGen !== (GEN_BEFORE_ENTRY ? genAtStart : generation))
    return; // rejected: a billing write followed the snapshot
  // Served now: it must not be older than an invalidated write.
  if (seenEntryVersion < invalidatedVersion) servedStale = true;
};

// GEN_BEFORE_ENTRY=true models reading the generation first (or in
// parallel): the value compared is the one seen before the entry read.
export const outageReadGenerationFirst = () => {
  if (!GEN_BEFORE_ENTRY || reader !== 'idle' || readerRuns >= 1) return;
  genAtStart = generation;
};

export const cachedEntitlementNotOlderThanInvalidatedWrite = () => !servedStale;

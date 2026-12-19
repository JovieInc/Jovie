// TLA-ts model: creator-profile claims racing each other (Postgres READ
// COMMITTED: a statement sees only rows committed before it started, and an
// advisory lock is held until commit).
//
// SCENARIO "spotify": at most one creator profile per Spotify artist id.
//   apps/web/lib/profile/spotify-profile-identity.ts lockSpotifyProfileIdentity /
//   assertSpotifyProfileIdentityAvailable is the ONLY guard: there is no unique
//   index on creator_profiles.spotify_id. Claim paths (lib/claim/**,
//   lib/agent-acquisition/draft-claim.server.ts, lib/onboarding/claim-profile.ts,
//   app/onboarding/actions/connect-spotify.ts, lib/discography/collaborator-
//   profile-reconciliation.ts) lock, recheck, write, commit. Other writers check
//   without the lock and write: app/app/(shell)/dashboard/releases/actions.ts
//   connectSpotifyArtist, app/onboarding/actions/enrich-profile.ts,
//   lib/dsp-enrichment/jobs/musicfetch-enrichment.ts applyDspUpdates,
//   lib/ingestion/flows/social-platform-flow.ts insert. UNLOCKED_WRITER makes
//   writer 1 one of those (debt JOV-17616).
//
// SCENARIO "user": one user, two claim transactions for two different profiles
//   (lib/claim/finalize.ts claimPrebuiltProfileForUser / reservePrebuiltProfile
//   ForUser, draft-claim.server.ts claimInTransaction). The conflict check's
//   FOR UPDATE locks existing rows only, so without USER_LOCK (pg_advisory_xact_
//   lock on the user, lockUserProfileClaims) both see "no claimed profile".
//   STALE_OWNER_ROW: profile 0 still has a user_profile_claims owner row of an
//   earlier owner (lib/waitlist/approval.ts unclaims without deleting it);
//   OWNER_UPSERT=false is the old onConflictDoNothing that kept that row, which
//   switchActiveProfile trusts as ownership.
//
// SCENARIO "draft": two users claim one agent draft
//   (lib/agent-acquisition/draft-reservation.server.ts reserveAgentDraft CAS,
//   5-minute stale takeover; draft-claim.server.ts claimAgentDraft). A claim
//   transaction may outlive its reservation (LIVE_BEYOND_LEASE) or crash. Every
//   draft is a Spotify artist and the claim takes the Spotify identity lock and
//   rechecks before writing spotify_id, so the takeover cannot make a second
//   profile. SPOTIFY_LOCK=false shows that this lock is what holds it.
//
// SCENARIO "status": onboarding writes to users.user_status
//   (finalize.ts ensureOnboardingUserRow ON CONFLICT, upsertUserActiveProfile,
//   claimPrebuiltProfileForUser). PRESERVE=false is the old unconditional write.
//
// Invariants:
// - atMostOneProfilePerSpotifyArtist: no two committed profiles share the artist.
// - claimFlowsGiveAUserOneClaimedProfile: claim flows refuse a user's second
//   claimed profile ("You already own @x"; createAdditionalProfile is separate).
// - ownerClaimRowMatchesProfileOwner: a claimed profile's owner row names its owner.
// - atMostOneProfilePerDraft: one draft yields at most one profile.
// - statusNeverRegresses: onboarding never moves an active user back to
//   onboarding_incomplete and never lifts a ban.
//
// Constants are rewritten per case by scripts/formal/run-models.mjs.
type Actor = 0 | 1;
type Pc = 'idle' | 'locked' | 'checked' | 'written' | 'done' | 'crashed';
type Owner = 'none' | 'U' | 'V';
type Status = 'onboarding_incomplete' | 'active' | 'banned';

const SCENARIO = 'spotify' as string;
const UNLOCKED_WRITER = false as boolean;
const USER_LOCK = true as boolean;
const STALE_OWNER_ROW = true as boolean;
const OWNER_UPSERT = true as boolean;
const SPOTIFY_LOCK = true as boolean;
const LIVE_BEYOND_LEASE = true as boolean;
const PRESERVE = true as boolean;
const INITIAL_STATUS = 'banned' as string;

// Two transactions (writers, claims or claimants), one advisory lock key.
let pc0: Pc = 'idle';
let pc1: Pc = 'idle';
let lockHolder = -1; // -1 free, else the actor holding the advisory lock
let committed0 = false; // actor's profile committed (with artist / claimed)
let committed1 = false;
// "user": user_profile_claims owner row per profile.
let owner0: Owner = 'none';
let owner1: Owner = 'none';
let initDone = false;
// "draft": agent_visibility_drafts.claimed_at holder and staleness.
let reservation = -1;
let stale = false;
let resv0 = false; // actor's reserveAgentDraft returned true
let resv1 = false;
let crashes = 0;
// "status"
let status: Status = 'onboarding_incomplete';
let upserted = false;
let reserved = false;
let claimed = false;

const pcOf = (a: Actor) => (a === 0 ? pc0 : pc1);
const setPc = (a: Actor, p: Pc) => {
  if (a === 0) pc0 = p;
  else pc1 = p;
};
const reservedBy = (a: Actor) => (a === 0 ? resv0 : resv1);
const committedOther = (a: Actor) => (a === 0 ? committed1 : committed0);
const usesLock = (a: Actor) => {
  if (SCENARIO === 'spotify') return a === 0 || !UNLOCKED_WRITER;
  if (SCENARIO === 'user') return USER_LOCK;
  return SPOTIFY_LOCK;
};
const releaseLock = (a: Actor) => {
  if (lockHolder === a) lockHolder = -1;
};

export const init_ = () => {
  if (initDone) return;
  initDone = true;
  if (SCENARIO === 'user' && STALE_OWNER_ROW) owner0 = 'V';
  if (SCENARIO === 'status') {
    if (INITIAL_STATUS === 'banned') status = 'banned';
    else if (INITIAL_STATUS === 'active') status = 'active';
  }
};

// "draft" only: claimAgentDraft reserves before its transaction. A committed
// profile for the draft short-circuits (findClaimedProfileForDraft). The
// transaction that follows a successful reserve never re-checks the
// reservation (no fence).
export const reserve = (a: Actor) => {
  if (SCENARIO !== 'draft' || !initDone || pcOf(a) !== 'idle') return;
  if (reservedBy(a) || committed0 || committed1) return;
  if (reservation === -1) {
    reservation = a;
  } else if (stale && reservation !== a) {
    reservation = a; // CAS on the exact stale claimed_at value seen
    stale = false;
  } else {
    return;
  }
  if (a === 0) resv0 = true;
  else resv1 = true;
};

// Reservation goes stale after 5 minutes. In production a live claim cannot
// outlast it (LIVE_BEYOND_LEASE=false); a crashed one can.
export const expire = () => {
  if (SCENARIO !== 'draft' || reservation === -1 || stale) return;
  const holder: Actor = reservation === 0 ? 0 : 1;
  const live = pcOf(holder) !== 'crashed' && pcOf(holder) !== 'done';
  if (live && !LIVE_BEYOND_LEASE) return;
  stale = true;
};

const mayBegin = (a: Actor) => {
  if (!initDone || pcOf(a) !== 'idle') return false;
  if (SCENARIO === 'draft') return reservedBy(a);
  return SCENARIO === 'spotify' || SCENARIO === 'user';
};

// Transaction start: take the advisory lock (if this path uses one).
export const begin = (a: Actor) => {
  if (!mayBegin(a)) return;
  if (usesLock(a)) {
    if (lockHolder !== -1) return;
    lockHolder = a;
  }
  setPc(a, 'locked');
};

// Recheck under the lock (fresh READ COMMITTED snapshot).
export const check = (a: Actor) => {
  if (pcOf(a) !== 'locked') return;
  if (committedOther(a)) {
    // Conflict: abort. The draft's lost-ack branch keeps a reservation that
    // backs a committed profile, so nothing is released here.
    releaseLock(a);
    setPc(a, 'done');
    return;
  }
  setPc(a, 'checked');
};

export const write = (a: Actor) => {
  if (pcOf(a) !== 'checked') return;
  setPc(a, 'written');
};

export const commit = (a: Actor) => {
  if (pcOf(a) !== 'written') return;
  if (a === 0) committed0 = true;
  else committed1 = true;
  if (SCENARIO === 'user') {
    const current = a === 0 ? owner0 : owner1;
    const next: Owner = OWNER_UPSERT || current === 'none' ? 'U' : current;
    if (a === 0) owner0 = next;
    else owner1 = next;
  }
  releaseLock(a);
  setPc(a, 'done');
};

// "draft": the claim process dies mid-transaction; the transaction aborts.
export const crash = (a: Actor) => {
  if (SCENARIO !== 'draft' || crashes >= 1) return;
  const p = pcOf(a);
  if (p !== 'locked' && p !== 'checked' && p !== 'written') return;
  crashes += 1;
  releaseLock(a);
  setPc(a, 'crashed');
};

// "status": the three onboarding writes, each once, in any order.
const onboardingStatus = (target: Status): Status => {
  if (!PRESERVE) return target;
  if (status === 'banned') return status;
  if (target === 'onboarding_incomplete' && status === 'active') return status;
  return target;
};
export const onboardingUpsertConflict = () => {
  if (SCENARIO !== 'status' || !initDone || upserted) return;
  upserted = true;
  status = onboardingStatus('onboarding_incomplete');
};
export const reserveProfile = () => {
  if (SCENARIO !== 'status' || !initDone || reserved) return;
  reserved = true;
  status = onboardingStatus('onboarding_incomplete');
};
export const claimProfile = (finalize: boolean) => {
  if (SCENARIO !== 'status' || !initDone || claimed) return;
  claimed = true;
  status = onboardingStatus(finalize ? 'active' : 'onboarding_incomplete');
};

export const atMostOneProfilePerSpotifyArtist = () =>
  SCENARIO !== 'spotify' || !(committed0 && committed1);
export const claimFlowsGiveAUserOneClaimedProfile = () =>
  SCENARIO !== 'user' || !(committed0 && committed1);
export const ownerClaimRowMatchesProfileOwner = () =>
  SCENARIO !== 'user' ||
  ((!committed0 || owner0 === 'U') && (!committed1 || owner1 === 'U'));
export const atMostOneProfilePerDraft = () =>
  SCENARIO !== 'draft' || !(committed0 && committed1);
export const statusNeverRegresses = () =>
  SCENARIO !== 'status' ||
  !initDone ||
  ((INITIAL_STATUS !== 'banned' || status === 'banned') &&
    (INITIAL_STATUS !== 'active' || status === 'active'));

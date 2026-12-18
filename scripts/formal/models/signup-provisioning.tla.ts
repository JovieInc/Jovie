// TLA-ts model: signup provisioning of the Jovie users row.
//
// The Better Auth create.after hook (apps/web/lib/auth/provision.ts) races the
// auth gate's lazy create (upsertUser, then tryAdoptExistingUser on an email
// conflict). Outside dependencies fail independently: when the waitlist or
// settings read is down the hook gives up and the gate must still provision,
// so a provider outage degrades signup instead of blocking it.
// DB constraints: users.email unique, users.better_auth_user_id unique.
//
// noAccountTakeover fails today for an unverified email on an unlinked
// pre-cutover row, and for a stale row linked to another auth user: the gate
// adopts by email alone. That is recorded debt in baseline.json (JOV-17551).
//
// Constants are rewritten per case by scripts/formal/run-models.mjs.
type Who = 'X' | 'Y';
let rows: Array<[number, Who | null, boolean]> = []; // [id, baUser, hasEmail e]
let nextId = 1;
let hookDone = false;
let gateAttempts = 0;
const CLERK_ERA_ROW = true; // a pre-cutover row with email e and no BA link
const VERIFIED = true; // BA user's email is verified (OTP / Google)
const STALE_ROW_OF_Y = false; // row still holding email e but linked to another BA user Y

export const init_ = () => {
  if (nextId !== 1) return;
  if (CLERK_ERA_ROW) rows = [[0, null, true]];
  else if (STALE_ROW_OF_Y) rows = [[0, 'Y', true]];
  nextId = 2;
};
const linked = (w: Who) => rows.some(r => r[1] === w);
const emailTaken = () => rows.some(r => r[2]);

// Hook for BA user X (email e). `waitlistDown`: waitlist/settings query throws -> returns null.
export const hook = (waitlistDown: boolean) => {
  if (nextId === 1 || hookDone) return;
  hookDone = true;
  if (linked('X')) return;
  if (VERIFIED) {
    const i = rows.findIndex(r => r[2] && r[1] === null);
    if (i >= 0) {
      rows = rows.map((r, j) => (j === i ? [r[0], 'X', r[2]] : r));
      return;
    }
  }
  // The waitlist or settings read is down: the hook gives up, and the gate
  // must still provision on the next request (converges).
  if (waitlistDown) return;
  if (!emailTaken()) {
    rows = [...rows, [nextId, 'X', true]];
    nextId += 1;
    return;
  }
  // onConflictDoNothing -> converge
  if (linked('X')) return;
  if (VERIFIED) {
    const i = rows.findIndex(r => r[2] && r[1] === null);
    if (i >= 0) rows = rows.map((r, j) => (j === i ? [r[0], 'X', r[2]] : r));
  }
};

// gate.ts lazy create on the next request(s) for BA user X.
export const gate = () => {
  if (nextId === 1 || gateAttempts >= 2) return;
  gateAttempts += 1;
  if (linked('X')) return;
  if (!emailTaken()) {
    rows = [...rows, [nextId, 'X', true]];
    nextId += 1;
    return;
  }
  // unique violation on email -> adopt the row that owns the email (no IS NULL check)
  rows = rows.map(r => (r[2] ? [r[0], 'X', r[2]] : r));
};

export const atMostOneRowPerUser = () =>
  rows.filter(r => r[1] === 'X').length <= 1;
export const emailUnique = () => rows.filter(r => r[2]).length <= 1;
// After the hook ran and the gate had its chance, X has an app row.
export const converges = () => !(hookDone && gateAttempts >= 1) || linked('X');
// Ownership: a pre-existing row (id 0) only goes to X if it was unlinked AND X verified the email.
export const noAccountTakeover = () => {
  const r0 = rows.find(r => r[0] === 0);
  if (!r0 || r0[1] !== 'X') return true;
  return CLERK_ERA_ROW && VERIFIED;
};

import assert from 'node:assert/strict';
import {
  chosenHandle,
  reachSignInCode,
  watchWaitlistVisits,
} from './flow-new-user.mjs';

/** The app retries an undecided claim for about 27 seconds. */
const DECISION_MS = 60_000;

/**
 * What one claim response decided about a new artist. `null` means it decided
 * nothing yet and the app will ask again.
 * @returns {'admitted-awaiting-proof' | 'waitlisted' | 'undecided' | 'failed' | null}
 */
export function classifyClaim({ ok, body, handle }) {
  if (!ok || !body || typeof body !== 'object') return 'failed';
  if (body.waitlist) return 'waitlisted';
  if (body.admissionPending) return 'undecided';
  if (body.waitlistIntakeRequired || body.profileError) return 'failed';
  if (!body.profile?.profileId) return null;
  // A page that is already public skipped the ownership hold, so it fails.
  return body.proofPending === true && body.profile.handle === handle
    ? 'admitted-awaiting-proof'
    : 'failed';
}

/**
 * Sign up as a new artist and stop at the admission decision. Admission means
 * a usable account with a private page; publishing it needs an operator, which
 * this flow never does.
 */
export default async function flow({
  page,
  snap,
  otp,
  email,
  ARTIST,
  ARTIST_SPOTIFY,
  ORIGIN,
  sql,
  decisionMs = DECISION_MS,
  customer = false,
}) {
  const origin = new URL(ORIGIN).origin;
  const timeout = 60_000;
  const handle = chosenHandle();
  const waitlist = watchWaitlistVisits(page);
  /** @type {ReturnType<typeof classifyClaim>} */
  let admission = null;
  let profileId = null;
  let naturallyPublic = false;
  let settle = () => {};
  const settled = new Promise(resolve => {
    settle = () => resolve(undefined);
  });

  /** @param {import('playwright').Response} response */
  async function onResponse(response) {
    const url = new URL(response.url());
    if (
      url.origin !== origin ||
      url.pathname !== '/api/onboarding/claim' ||
      response.request().method() !== 'POST'
    )
      return;
    const body = await response.json().catch(() => null);
    const decided = classifyClaim({ ok: response.ok(), body, handle });
    if (decided === null) return;
    naturallyPublic =
      customer &&
      response.ok() &&
      body?.profile?.profileId &&
      body.profile.handle === handle &&
      !body.proofPending &&
      !body.waitlist &&
      !body.admissionPending &&
      !body.waitlistIntakeRequired &&
      !body.profileError;
    admission = decided;
    profileId = body?.profile?.profileId ?? null;
    if (
      naturallyPublic ||
      decided === 'admitted-awaiting-proof' ||
      decided === 'waitlisted'
    )
      settle();
  }

  try {
    const { code, codeInput } = await reachSignInCode({
      page,
      snap,
      otp,
      email,
      ARTIST,
      ARTIST_SPOTIFY,
      origin,
      handle,
      timeout,
    });
    page.on('response', onResponse);
    await codeInput.fill(code, { timeout });
    let timer;
    await Promise.race([
      settled,
      new Promise(resolve => {
        timer = setTimeout(resolve, decisionMs);
      }),
    ]);
    clearTimeout(timer);

    if (waitlist.visited()) admission = 'waitlisted';
    if (
      customer &&
      !waitlist.visited() &&
      (naturallyPublic || admission === 'admitted-awaiting-proof')
    ) {
      const { finishCustomer } = await import('./first-customer.mjs');
      await finishCustomer({
        page,
        snap,
        sql,
        email,
        handle,
        profileId,
        artist: ARTIST,
        origin,
        publicPage: Boolean(naturallyPublic),
      });
      assert.ok(!waitlist.visited());
      return;
    }
    if (admission === 'admitted-awaiting-proof') {
      const [row] =
        await sql`SELECT is_public FROM creator_profiles WHERE id = ${profileId}`;
      if (row?.is_public !== false) admission = 'failed';
    }
    await snap('admission decided', { admission: admission ?? 'failed' });
    assert.equal(admission, 'admitted-awaiting-proof');
  } finally {
    page.off('response', onResponse);
    waitlist.stop();
  }
}

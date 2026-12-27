import assert from 'node:assert/strict';
import {
  chosenHandle,
  reachSignInCode,
  watchWaitlistVisits,
} from './flow-new-user.mjs';

/** The app retries an undecided claim for about 27 seconds. */
const DECISION_MS = 60_000;

/** @type {ReadonlySet<string | null>} */
export const ADMITTED = new Set(['admitted-awaiting-proof', 'admitted-public']);

/**
 * What one claim response decided about a new artist. `null` means it decided
 * nothing yet and the app will ask again.
 * @returns {'admitted-awaiting-proof' | 'admitted-public' | 'waitlisted' | 'undecided' | 'failed' | null}
 */
export function classifyClaim({ ok, body, handle }) {
  if (!ok || !body || typeof body !== 'object') return 'failed';
  if (body.waitlist) return 'waitlisted';
  if (body.admissionPending) return 'undecided';
  if (body.waitlistIntakeRequired || body.profileError) return 'failed';
  if (!body.profile?.profileId) return null;
  if (body.profile.handle !== handle) return 'failed';
  // Since #29936 a matched artist below the verification threshold is live at
  // once; one above it keeps a private page until ownership is confirmed.
  return body.proofPending === true
    ? 'admitted-awaiting-proof'
    : 'admitted-public';
}

/**
 * Sign up as a new artist and stop at the admission decision. Admission means
 * a usable account whose page is live, or private until ownership is confirmed;
 * confirming needs an operator, which this flow never does.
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
    admission = decided;
    profileId = body?.profile?.profileId ?? null;
    if (ADMITTED.has(decided) || decided === 'waitlisted') settle();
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
    if (customer && !waitlist.visited() && ADMITTED.has(admission)) {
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
        publicPage: admission === 'admitted-public',
      });
      assert.ok(!waitlist.visited());
      return;
    }
    if (ADMITTED.has(admission)) {
      const [row] =
        await sql`SELECT is_public FROM creator_profiles WHERE id = ${profileId}`;
      if (row?.is_public !== (admission === 'admitted-public'))
        admission = 'failed';
    }
    await snap('admission decided', { admission: admission ?? 'failed' });
    assert.ok(ADMITTED.has(admission));
  } finally {
    page.off('response', onResponse);
    waitlist.stop();
  }
}

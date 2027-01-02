import assert from 'node:assert/strict';

/**
 * Notice any visit to /waitlist, including one the app redirects away from.
 * @param {import('playwright').Page} page
 */
export function watchWaitlistVisits(page) {
  let visited = false;
  function recordNavigation(url) {
    const { pathname } = new URL(url);
    if (/^\/waitlist(?:\/|$)/u.test(pathname)) visited = true;
  }
  /** @param {import('playwright').Request} request */
  function onRequest(request) {
    if (request.isNavigationRequest()) recordNavigation(request.url());
  }
  /** @param {import('playwright').Frame} frame */
  function onNavigation(frame) {
    if (frame === page.mainFrame()) recordNavigation(frame.url());
  }
  page.on('request', onRequest);
  page.on('framenavigated', onNavigation);
  return {
    visited: () => visited,
    stop() {
      page.off('request', onRequest);
      page.off('framenavigated', onNavigation);
    },
  };
}

/** The handle this run asks for. */
export function chosenHandle() {
  const handle =
    process.env.REPLY1 ?? process.env.HANDLE ?? `gp${Date.now().toString(36)}`;
  assert.match(handle, /^[a-z0-9][a-z0-9_-]{0,29}$/u);
  return handle;
}

/**
 * Homepage to the emailed sign-in code: everything a new artist does before
 * the claim. Filling `code` into `codeInput` signs them in.
 */
export async function reachSignInCode({
  page,
  snap,
  otp,
  email,
  ARTIST,
  ARTIST_SPOTIFY,
  origin,
  handle,
  timeout,
}) {
  await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await snap('homepage');
  const reject = page.getByRole('button', { name: /reject all/i });
  if (await reject.isVisible()) await reject.click();

  await page
    .getByRole('link', { name: 'Claim your profile', exact: true })
    .and(page.getByTestId('homepage-primary-cta'))
    .click({ timeout });
  await page.waitForURL(
    url => url.origin === origin && url.pathname === '/start',
    { timeout }
  );
  await snap('who are you step');

  // From the first step the browser's Back still leaves sign-up (JOV-18766).
  await page.goBack({ timeout });
  await page.waitForURL(url => url.origin === origin && url.pathname === '/', {
    timeout,
  });
  await page.goForward({ timeout });
  await page.waitForURL(
    url => url.origin === origin && url.pathname === '/start',
    { timeout }
  );
  await snap('first step back leaves');

  // A blank /start opens the Who are you? step (JOV-17962).
  await page
    .getByRole('combobox', { name: 'Who are you?', exact: true })
    .fill(ARTIST_SPOTIFY, { timeout });
  await page.getByTestId('onboarding-who-use-link').click({ timeout });
  // Step 2 names the artist and shows their own covers.
  const musicStep = page.locator(
    '[data-testid="onboarding-music-step"][data-music-state="ready"]:not([data-catalog-releases="0"])'
  );
  await musicStep.waitFor({ timeout });
  await page
    .getByText(ARTIST, { exact: true })
    .filter({ visible: true })
    .first()
    .waitFor({ timeout });
  await snap('artist catalog preview');
  await page
    .getByRole('button', { name: 'That’s Me', exact: true })
    .click({ timeout });

  // Step 3 fills an address in; the walk types its own.
  const addressStep = page.getByTestId('onboarding-address-step');
  await addressStep.getByLabel('Your Address').fill(handle, { timeout });
  await addressStep.getByTestId('onboarding-confirm-handle').click({ timeout });
  await snap('handle confirmed');

  // Every origin opens the save step and picks email there.
  await page
    .getByRole('heading', { name: 'Save your page', exact: true })
    .waitFor({ timeout });
  await page.locator('[data-auth-email-method]').click({ timeout });

  // The email step keeps itself across a refresh (JOV-18766).
  await page
    .getByRole('heading', { name: 'What’s your email?', exact: true })
    .waitFor({ timeout });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page
    .getByRole('heading', { name: 'What’s your email?', exact: true })
    .waitFor({ timeout });
  await snap('email step survives a refresh');

  // The browser's Back goes one step back instead of leaving sign-up, with
  // the picked address still there (JOV-18766).
  await page.goBack({ timeout });
  await page
    .getByRole('heading', { name: 'Save your page', exact: true })
    .waitFor({ timeout });
  await page.getByText('jov.ie/' + handle, { exact: true }).waitFor({
    timeout,
  });
  await snap('browser back one step');

  // Forward again: pick email, then the code.
  await page.locator('[data-auth-email-method]').click({ timeout });
  const field = page.getByRole('textbox', { name: /^email/i }).last();
  await field.fill(email, { timeout });
  const signedUpAt = Date.now();
  await page
    .getByRole('button', { name: 'Send Code', exact: true })
    .last()
    .click({ timeout });
  const code = await otp(signedUpAt);
  const codeInput = page.getByTestId('otp-autofill-input').first();
  await codeInput.waitFor({ timeout });
  await snap('signup otp step');
  return { signedUpAt, code, codeInput };
}

/**
 * Record the signed-out claim through first value. The public profile must
 * belong to the artist and handle selected in this run.
 * @param {{
 *   page: import('playwright').Page,
 *   snap: (title: string, extra?: object) => Promise<void>,
 *   otp: (startedAt: number) => Promise<string>,
 *   email: string, ARTIST: string, ARTIST_SPOTIFY: string, ORIGIN: string
 * }} ctx
 */
export default async function flow({
  page,
  snap,
  otp,
  email,
  ARTIST,
  ARTIST_SPOTIFY,
  ORIGIN,
}) {
  const origin = new URL(ORIGIN).origin;
  const timeout = 60_000;
  const handle = chosenHandle();
  const waitlist = watchWaitlistVisits(page);

  try {
    const { signedUpAt, code, codeInput } = await reachSignInCode({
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
    const [claim] = await Promise.all([
      page.waitForResponse(
        response => {
          const url = new URL(response.url());
          return (
            url.origin === origin &&
            url.pathname === '/api/onboarding/claim' &&
            response.request().method() === 'POST'
          );
        },
        { timeout }
      ),
      codeInput.fill(code, { timeout }),
    ]);
    assert.ok(!waitlist.visited(), 'Walk visited /waitlist');
    assert.ok(claim.ok(), `Onboarding claim returned HTTP ${claim.status()}`);
    const result = await claim.json();
    assert.ok(
      !result.waitlist && !result.waitlistIntakeRequired,
      'Claim hit a waitlist wall'
    );
    assert.equal(
      result.profile?.handle,
      handle,
      'Claim did not keep the chosen handle'
    );
    assert.ok(result.profile?.profileId, 'Claim did not materialize a profile');
    await snap('signed in and onboarding claimed');

    if (origin === 'https://staging.jov.ie') {
      await snap('claim response', {
        ready: result.readyForCheckout === true,
        pending: result.proofPending === true,
        linked: Boolean(result.conversationId),
      });
      assert.equal(result.readyForCheckout, true);
      assert.ok(result.conversationId);
      await page.waitForURL(origin + '/onboarding/checkout', { timeout });
      const start = page.getByTestId('onboarding-checkout-start');
      await start.waitFor({ timeout });
      await snap('checkout offer');
      const guest = await page.context().browser().newPage();
      try {
        await verifyStagingProfile(guest, handle, ARTIST, result);
        await snap(
          result.proofPending
            ? 'private profile confirmed'
            : 'published artist confirmed'
        );
      } finally {
        await guest.close();
      }
      // A live session must never be followed. No payment details are entered.
      await page.route('https://checkout.stripe.com/**', route => {
        const request = route.request();
        return request.isNavigationRequest() &&
          !isTestCheckout(new URL(request.url()))
          ? route.abort()
          : route.continue();
      });
      const arrived = page.waitForURL(isTestCheckout, {
        timeout,
        waitUntil: 'commit',
      });
      // Observe navigation before clicking, then await it after checking the POST.
      arrived.catch(() => {});
      const [response] = await Promise.all([
        page.waitForResponse(
          r =>
            r.url() === origin + '/api/stripe/checkout' &&
            r.request().method() === 'POST',
          { timeout }
        ),
        start.click({ timeout }),
      ]);
      assert.ok(response.ok());
      await arrived;
      await snap('stripe test navigation');
      await page
        .getByText(/Jovie Pro/i)
        .filter({ visible: true })
        .first()
        .waitFor({ timeout });
      assert.ok(!waitlist.visited());
      assert.ok(isTestCheckout(new URL(page.url())));
      await snap('stripe test checkout');
      return;
    }
    assert.ok(
      !result.proofPending,
      'Claim requires operator proof before publication'
    );
    const profilePath = `/${handle}`;
    const response = await page.goto(`${origin}${profilePath}?mode=listen`, {
      waitUntil: 'domcontentloaded',
      timeout,
    });
    assert.equal(
      response?.status(),
      200,
      'Public profile did not return HTTP 200'
    );
    assert.equal(
      new URL(page.url()).pathname,
      profilePath,
      'Profile redirected'
    );
    await page
      .getByRole('heading', { level: 1, name: ARTIST, exact: true })
      .waitFor({ timeout });
    await page
      .locator(`a[href^="${profilePath}/"]:visible`)
      .first()
      .waitFor({ timeout });
    assert.ok(!waitlist.visited(), 'Walk visited /waitlist');
    await snap('profile live', {
      receiptReached: true,
      receiptMs: Date.now() - signedUpAt,
    });
  } catch (error) {
    if (waitlist.visited())
      throw new Error('Walk visited /waitlist', { cause: error });
    throw error;
  } finally {
    waitlist.stop();
  }
}

export function isTestCheckout(url) {
  return (
    url.origin === 'https://checkout.stripe.com' &&
    /^\/[cg]\/pay\/cs_test_[A-Za-z0-9]+$/u.test(url.pathname)
  );
}

// A guest must see the visibility promised by the claim, never an owner preview.
export async function verifyStagingProfile(guest, handle, artist, claim) {
  const url = 'https://staging.jov.ie/' + handle;
  const response = await guest.goto(url, { waitUntil: 'domcontentloaded' });
  assert.equal(guest.url(), url);
  if (claim.proofPending === true) {
    assert.equal(response?.status(), 404);
    return;
  }
  assert.ok(!Object.hasOwn(claim, 'proofPending'));
  assert.equal(response?.status(), 200);
  const name = guest
    .getByTestId('profile-header')
    .filter({ visible: true })
    .first();
  await name.waitFor();
  assert.equal((await name.innerText()).trim(), artist);
}

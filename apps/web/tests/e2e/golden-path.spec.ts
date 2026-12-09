import { neon } from '@neondatabase/serverless';
import { expect, type Page, test } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import { issueGoldenPathInvitation } from '@/lib/testing/golden-path-invitation-fixture';
import { installProviderFixtureImages } from '../fixtures/provider-images';
import {
  ensureSignedInUser,
  fillControlledInputUntilEnabled,
  getAdminCredentials,
  hasAdminCredentials,
} from '../helpers/auth';
import {
  selectGoldenPathArtist,
  teardownGoldenPathRun,
} from './helpers/claim-dogfood-fixtures';
import { completeGoldenPathBillingJourney } from './helpers/golden-path-billing';
import { completeCertifiedCheckoutControls } from './helpers/golden-path-checkout-controls';
import {
  proveAnonymousTranscriptReadback,
  proveClaimFreeAndOfferCone,
  proveClaimReset,
  visitGoldenPathDashboard,
} from './helpers/golden-path-cone';
import {
  type HomeGeometryCheckpoint,
  type HomeGeometryStage,
  waitForStableGeometry,
} from './helpers/golden-path-geometry';
import { observeHomeNavigation } from './helpers/golden-path-home-navigation';
import {
  measureHomeGreetingCenter,
  openHomeWelcome,
} from './helpers/golden-path-home-welcome';
import {
  captureKeyframe,
  inspectEssentialViewport,
  watchKeyframeErrors,
} from './helpers/golden-path-keyframes';
import { completeCertifiedPaidJourney } from './helpers/golden-path-paid-checkout';
import {
  assertPreviewCertificationReady,
  cleanupPreviewGoldenPathInvitations,
  freshGoldenPathEmail,
  isPreviewCertification,
  issuePreviewGoldenPathInvitation,
  type PreviewGoldenPathInvitation,
  prepareGoldenPathEmailOtp,
  preparePreviewLanding,
  preparePreviewOnboarding,
} from './helpers/golden-path-preview';
import { interceptGoldenPathTrackingCalls } from './helpers/golden-path-tracking';
import { expectPreviewIsReal } from './helpers/preview-media-quality';
import {
  installRuntimeAutomationBypass,
  resetAuthStatePreservingOnboardingSession,
} from './utils/runtime-automation-bypass';

/**
 * Golden Path E2E — Anonymous Chat -> Auth -> Claim -> Catalog -> Billing
 *
 * Tests the complete new-user journey end to end with REAL data:
 * - Real anonymous conversation persistence and Better Auth signup
 * - Deterministic confirmed artist/handle tool-call fixtures
 * - Real claim endpoint and public profile activation
 * - No pre-authenticated state
 *
 * Test artist: selected at run time from SHARED_E2E_ARTIST_POOL (first one with
 * no bound creator_profiles row) and released in teardown, so a stale binding
 * from an earlier run can never turn the claim step into ownership_conflict:v1.
 */

const REQUIRED_ENV = {
  DATABASE_URL: process.env.DATABASE_URL,
} as const;

let TEST_SPOTIFY_ARTIST: { id: string; name: string; url: string } = {
  id: '',
  name: '',
  url: '',
};
/** Journey identities this run created; teardown touches only these. */
const GOLDEN_PATH_RUN_EMAILS = new Set<string>();
const PREVIEW_INVITATIONS: PreviewGoldenPathInvitation[] = [];
let previewFixturesReady = false;

const IS_LOCAL_AUTH_BYPASS =
  process.env.E2E_USE_TEST_AUTH_BYPASS === '1' ||
  process.env.NEXT_PUBLIC_AUTH_MOCK === '1' ||
  process.env.NEXT_PUBLIC_AUTH_PROXY_DISABLED === '1';
const IS_REQUIRED_GOLDEN_PATH = process.env.GOLDEN_PATH_REQUIRED === '1';

test.beforeEach(async ({ page }) => {
  if (process.env.JOURNEY_PROVIDER_FIXTURES === 'spotify,musicfetch')
    await installProviderFixtureImages(page);
});

/**
 * Auth is real from this journey; the Insight response below is a fixture.
 * Nov 14: an active AI insight used to become a chore ("Review your tip flow
 * with Jovie" + "Draft This With Jovie"). Home now shows only finished work on
 * a real item, so with an insight and no finished result it shows the
 * greeting and composer alone.
 */
async function verifyHomeWelcome(page: Page) {
  const insight = {
    id: 'home-tip-fixture',
    insightType: 'tip_hotspot',
    category: 'revenue',
    priority: 'high',
    title: '27 tip link clicks, zero tips completed',
    description: '',
    actionSuggestion: 'Close the conversion gap.',
    confidence: '0.90',
    status: 'active',
    periodStart: new Date(Date.now() - 86_400_000).toISOString(),
    periodEnd: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  };
  let chatPosts = 0;
  const watchPosts = (request: import('@playwright/test').Request) => {
    if (
      request.method() === 'POST' &&
      new URL(request.url()).pathname === '/api/chat'
    )
      chatPosts++;
  };
  page.on('request', watchPosts);
  await page.route('**/api/insights/summary', route =>
    route
      .fulfill({
        json: {
          insights: [insight],
          totalActive: 1,
          lastGeneratedAt: new Date().toISOString(),
        },
      })
      .catch(() => {})
  );
  const heading = page.getByTestId('chat-empty-state-greeting-text');
  const input = page.getByRole('textbox', {
    name: 'Chat message input',
    exact: false,
  });
  const assertNoChore = async () => {
    await expect(page.getByTestId('chat-empty-state-result')).toHaveCount(0);
    await expect(page.getByText(insight.title, { exact: true })).toHaveCount(0);
    await expect(page.getByText(/tip flow/i)).toHaveCount(0);
    await expect(page.getByText('Finding your next step…')).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Draft This With Jovie' })
    ).toHaveCount(0);
    await expect(
      page.getByRole('link', { name: 'Review Your Profile' })
    ).toHaveCount(0);
  };
  let previousGeometry: HomeGeometryCheckpoint | undefined;
  const assertGeometry = async (stage: HomeGeometryStage) => {
    previousGeometry = await waitForStableGeometry(
      page,
      '[data-testid="chat-composer-surface"]',
      { stage, previous: previousGeometry }
    );
    expect(previousGeometry.state.route).toBe('chat');
    const selectors: string[] = [];
    for (const button of await page
      .getByTestId('chat-composer-surface')
      .getByRole('button')
      .all()) {
      const name = await button.getAttribute('aria-label');
      const painted = await button.evaluate(el => {
        const box = el.getBoundingClientRect();
        return (
          box.width > 0 &&
          box.height > 0 &&
          getComputedStyle(el).opacity !== '0'
        );
      });
      if (name && painted)
        selectors.push(
          `[data-testid="chat-composer-surface"] button[aria-label=${JSON.stringify(name)}]`
        );
    }
    expect(
      await inspectEssentialViewport(page, [
        ...selectors,
        '[data-testid="chat-empty-state-greeting-text"]',
        '[data-testid="chat-composer-surface"]',
        '[aria-label="Chat message input" i]',
      ])
    ).toEqual({ supported: true, findings: [] });
    const centering = await measureHomeGreetingCenter(page);
    expect(centering).not.toBeNull();
    if (centering)
      expect(centering.delta).toBeLessThanOrEqual(centering.tolerance);
    await expect(heading).toHaveCount(1);
    await expect(heading).toContainText(TEST_SPOTIFY_ARTIST.name.split(' ')[0]);
    await expect(page.getByTestId('chat-empty-state-sample')).toHaveCount(0);
    await assertNoChore();
  };
  const navigation = observeHomeNavigation(page);
  try {
    for (const viewport of [
      { width: 1440, height: 900 },
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 615, height: 407 },
    ]) {
      navigation.beginViewport();
      await page.setViewportSize(viewport);
      previousGeometry = undefined;
      await page.emulateMedia({
        reducedMotion: viewport.width === 615 ? 'reduce' : 'no-preference',
      });
      const { initialGreeting, before } = await openHomeWelcome(
        page,
        TEST_SPOTIFY_ARTIST.name.split(' ')[0]
      );
      await expect(heading).toHaveText(initialGreeting!);
      // Same chunk-swap race as the helper's `before` read: re-read the box
      // until the mounted composer yields a real one, never a single sample.
      const sample: {
        after: import('./helpers/golden-path-home-welcome').BoundingBox | null;
      } = { after: null };
      await expect
        .poll(
          async () => {
            sample.after = await input.boundingBox();
            return sample.after;
          },
          { timeout: 15_000, message: 'mounted composer box' }
        )
        .not.toBeNull();
      expect(before).not.toBeNull();
      expect(sample.after).not.toBeNull();
      if (before && sample.after) {
        expect(Math.abs(before.y - sample.after.y)).toBeLessThanOrEqual(1);
      }
      await assertGeometry('initial');
      if (viewport.width === 1440) {
        // Independent deliberate red: truthful content, wrong bottom placement.
        const group = page.locator('[data-empty-chat-suggestions]');
        const previousStyle = await group.getAttribute('style');
        await group.evaluate(el => {
          (el as HTMLElement).style.marginTop = 'auto';
          (el as HTMLElement).style.marginBottom = '0';
        });
        const misplaced = await measureHomeGreetingCenter(page);
        expect(misplaced).not.toBeNull();
        if (misplaced)
          expect(misplaced.delta).toBeGreaterThan(misplaced.tolerance);
        await group.evaluate((el, style) => {
          if (style === null) el.removeAttribute('style');
          else el.setAttribute('style', style);
        }, previousStyle);
        await assertGeometry('after-style-restore');
      }
      await page.waitForTimeout(1000); // Idle effects are part of the contract.
      await assertGeometry('after-idle');
      expect(chatPosts).toBe(0);
      if (process.env.GOLDEN_PATH_KEYFRAME_DIR) {
        await captureKeyframe(page, `home-welcome-${viewport.width}`, {
          expectedArtistName: TEST_SPOTIFY_ARTIST.name,
        });
        await assertGeometry('after-keyframe');
      }
    }
  } catch (error) {
    await navigation.attachFailure(test.info()).catch(() => undefined);
    throw error;
  } finally {
    navigation.dispose();
    page.off('request', watchPosts);
    await page.unroute('**/api/insights/summary');
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
  }
}

function hasRealEnv(): boolean {
  return Object.values(REQUIRED_ENV).every(
    v => v && !v.includes('mock') && !v.includes('dummy')
  );
}

/**
 * Approve the newly provisioned Better Auth user via direct Neon HTTP query.
 *
 * The onboarding page's server component creates users via the WebSocket
 * pool, but concurrent SSR renders in Next.js can abort the pool queries.
 * Provisioning happens in the Better Auth create hook; this update makes the
 * ephemeral test identity eligible to enter onboarding.
 *
 */
async function ensureDbUser(betterAuthUserId: string) {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) throw new Error('DATABASE_URL required for DB user creation');

  const sql = neon(dbUrl);

  await expect
    .poll(
      async () => {
        const [user] = await sql`
          UPDATE users
          SET user_status = 'waitlist_approved', name = COALESCE(NULLIF(BTRIM(name), ''), 'Golden Path Artist'), updated_at = NOW()
          WHERE better_auth_user_id = ${betterAuthUserId}
          RETURNING id
        `;
        return user?.id ?? null;
      },
      {
        message:
          'Better Auth app-user provisioning hook did not create a linked users row',
        timeout: 30_000,
      }
    )
    .toBeTruthy();

  // The sign-in response is still withheld at this point, so the browser has
  // neither the new session cookie nor a chance to cache the pending state.
  // Approving here removes the old cache-invalidation race entirely.
}

/** Exercise the Google handoff and its denied-provider recovery UI. */
async function exerciseGoogleProviderRecovery(page: Page): Promise<void> {
  const signupPath = `/signup?plan=pro&interval=month&artist_name=${encodeURIComponent(TEST_SPOTIFY_ARTIST.name)}&redirect_url=%2Fstart`;
  await page.goto(signupPath, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-auth-shell-hydrated="true"]')).toBeVisible({
    timeout: 30_000,
  });
  const signupOrigin = new URL(page.url()).origin;
  let errorReturn: string | null = null;

  const googleRoute = async (route: import('@playwright/test').Route) => {
    await route.abort('aborted');
  };
  const socialRoute = async (route: import('@playwright/test').Route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        redirect: true,
        url: 'https://accounts.google.com/o/oauth2/v2/auth?client_id=golden-path&redirect_uri=http%3A%2F%2Flocalhost%3A3250%2Fapi%2Fauth%2Fcallback%2Fgoogle',
      }),
    });
  };
  // Provider credentials and consent remain Google-owned. Stub only the
  // transport response at the Better Auth boundary, then exercise the real
  // hydrated button, redirect behavior, denial return, and saved offer state.
  await page.route('**/api/auth/sign-in/social', socialRoute);
  await page.route('https://accounts.google.com/**', googleRoute);
  try {
    const socialPost = page.waitForRequest(
      request =>
        request.method() === 'POST' &&
        new URL(request.url()).pathname === '/api/auth/sign-in/social',
      { timeout: 30_000 }
    );
    const providerNavigation = page.waitForRequest(
      request =>
        request.isNavigationRequest() &&
        new URL(request.url()).hostname === 'accounts.google.com',
      { timeout: 30_000 }
    );
    await page
      .locator('button[data-auth-provider-slot="google"]')
      .click({ noWaitAfter: true });
    const [request, providerRequest] = await Promise.all([
      socialPost,
      providerNavigation,
    ]);
    const body = request.postDataJSON() as Record<string, unknown>;
    expect(body.provider).toBe('google');
    // Auth returns through the server entry so access and subscriber state
    // resolve before checkout. Every callback must retain the explicit intent.
    for (const field of [
      'callbackURL',
      'newUserCallbackURL',
      'errorCallbackURL',
    ] as const) {
      expect(body[field]).toEqual(expect.any(String));
      expect(body[field]).not.toBe('');
      const callback = new URL(String(body[field]), signupOrigin);
      expect(callback.origin).toBe(signupOrigin);
      expect(callback.pathname).toBe(APP_ROUTES.SIGNUP);
      expect(callback.username).toBe('');
      expect(callback.password).toBe('');
      expect(callback.hash).toBe('');
      for (const [key, value] of Object.entries({
        redirect_url: APP_ROUTES.START,
        plan: 'pro',
        interval: 'month',
        artist_name: TEST_SPOTIFY_ARTIST.name,
      })) {
        expect(callback.searchParams.getAll(key)).toEqual([value]);
      }
      expect(callback.searchParams.getAll('oauth_error')).toEqual([]);
      expect(callback.searchParams.getAll('error')).toEqual(
        field === 'errorCallbackURL' ? ['oauth_failed'] : []
      );
      if (field === 'errorCallbackURL')
        errorReturn = callback.pathname + callback.search;
    }
    expect(new URL(providerRequest.url()).hostname).toBe('accounts.google.com');
  } finally {
    await page.unroute('**/api/auth/sign-in/social', socialRoute);
    await page.unroute('https://accounts.google.com/**', googleRoute);
  }

  expect(errorReturn).not.toBeNull();
  await page.goto(errorReturn!, {
    waitUntil: 'domcontentloaded',
  });
  // JOV-8349: keep a missing canonical recovery message red while continuing
  // the same identity's email fallback and downstream Home/billing checks.
  await expect
    .soft(page.getByRole('alert').first())
    .toContainText('Something went wrong with sign-up. Please try again.', {
      timeout: 30_000,
    });
  const savedIntent = await page.evaluate(() =>
    sessionStorage.getItem('jovie_plan_intent')
  );
  expect(savedIntent).toBeTruthy();
  expect(JSON.parse(String(savedIntent))).toMatchObject({
    artist: TEST_SPOTIFY_ARTIST.name,
    interval: 'month',
    plan: 'pro',
  });

  // Continue through the product's card-free first-value path before upgrading.
  // This overwrites only the offer tier; the anonymous claim session and artist
  // survive into email fallback, and billing later receives explicit correlation.
  await page.goto(
    `/signup?plan=free&artist_name=${encodeURIComponent(TEST_SPOTIFY_ARTIST.name)}&redirect_url=%2Fstart`,
    { waitUntil: 'domcontentloaded' }
  );
  await expect(page.locator('[data-auth-shell-hydrated="true"]')).toBeVisible({
    timeout: 30_000,
  });
  const fallbackIntent = await page.evaluate(() =>
    sessionStorage.getItem('jovie_plan_intent')
  );
  expect(JSON.parse(String(fallbackIntent))).toMatchObject({
    artist: TEST_SPOTIFY_ARTIST.name,
    plan: 'free',
  });
}

/**
 * Records an operator approval for a fresh golden-path user as the admin
 * approval path does: an approved waitlist entry linked to the user plus an
 * `admin` audit row. Without it a claim is private until proof, which is the
 * product contract this fixture must not paper over.
 */
async function recordOperatorApproval(
  sql: ReturnType<typeof neon<false, false>>,
  betterAuthUserId: string,
  email: string
) {
  const [user] = (await sql`
    SELECT id, waitlist_entry_id AS "waitlistEntryId"
    FROM users
    WHERE better_auth_user_id = ${betterAuthUserId}
  `) as unknown as { id: string; waitlistEntryId: string | null }[];
  expect(user, 'Golden Path user must exist before approval').toBeTruthy();
  const normalized = email.trim().toLowerCase();
  let entryId = user.waitlistEntryId;
  if (!entryId) {
    const [existing] = (await sql`
      SELECT id FROM waitlist_entries
      WHERE email_normalized = ${normalized} AND canonical = true
      LIMIT 1
    `) as unknown as { id: string }[];
    entryId = existing?.id ?? null;
  }
  if (entryId) {
    await sql`
      UPDATE waitlist_entries
      SET status = 'approved', approved_at = now(), updated_at = now()
      WHERE id = ${entryId}
    `;
  } else {
    const [created] = (await sql`
      INSERT INTO waitlist_entries (email, email_normalized, status, source, approved_at)
      VALUES (${email}, ${normalized}, 'approved', 'golden_path_operator_approval', now())
      RETURNING id
    `) as unknown as { id: string }[];
    entryId = created.id;
  }
  await sql`
    INSERT INTO waitlist_audit_logs (waitlist_entry_id, actor_type, to_status, reason)
    VALUES (${entryId}, 'admin', 'approved', 'golden-path operator approval fixture')
  `;
  await sql`UPDATE users SET waitlist_entry_id = ${entryId} WHERE id = ${user.id}`;
}

/** Complete the inline email sign-up with a stale homepage handle in the URL. */
async function createFreshUserOnce(page: Page, lockedHandle: string) {
  const email = freshGoldenPathEmail();
  GOLDEN_PATH_RUN_EMAILS.add(email);
  const sql = neon(process.env.DATABASE_URL!);
  if (process.env.FEATURE_PUBLIC_SIGNUP_CLOSED === 'true') {
    if (isPreviewCertification()) {
      PREVIEW_INVITATIONS.push(
        await issuePreviewGoldenPathInvitation(
          async (query, params) => sql.query(query, params),
          email
        )
      );
    } else {
      await issueGoldenPathInvitation(
        async (query, params) => sql.query(query, params),
        email
      );
    }
  }
  const preparedAuth = await prepareGoldenPathEmailOtp(page, {
    email,
    entryPath: `/start?handle=entry-${lockedHandle}`,
    recovery: {
      initialEmail: email.replace('gp-', 'gp-abandoned-'),
      resendCode: true,
    },
    // Keep → auth already wrote a terminal proposeNextStep before signup
    // (JOV-14011). Approve the linked app row *and* record the operator
    // audit while the sign-in response is withheld so the first /start claim
    // can publish (private-until-proof) instead of leaving an unproven page.
    beforeResponseFulfill: async betterAuthUserId => {
      await ensureDbUser(betterAuthUserId);
      await recordOperatorApproval(sql, betterAuthUserId, email);
    },
  });

  // OTP verification hard-navigates to /start as soon as Better Auth returns.
  // New app users begin in the pending waitlist state, so approve the linked
  // app row while the sign-in response is withheld from the browser. This
  // preserves the real session cookie and lets the first /start mount perform
  // the one authoritative claim without racing the start-route auth gate.
  try {
    // The server-restored card shows the locked handle even with a stale entry URL.
    await expect(
      page.getByRole('heading', {
        name: new RegExp(`^(Claim|Reserve) @${lockedHandle}$`),
      })
    ).toBeVisible();

    // The claim hands off to checkout; a handle-free /start is not observable.
    const claimResponsePromise = page.waitForResponse(
      response =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/api/onboarding/claim',
      { timeout: 30_000 }
    );
    void claimResponsePromise.catch(() => undefined);
    const { betterAuthUserId } = await preparedAuth.submit();
    const claimResponse = await claimResponsePromise;
    expect(claimResponse.status()).toBe(200);
    await expect(page).toHaveURL(
      url => url.pathname === APP_ROUTES.ONBOARDING_CHECKOUT,
      { timeout: 30_000 }
    );
    const claimPayload = (await claimResponse.json()) as {
      claimed?: number;
      conversationId?: string;
      readyForCheckout?: boolean;
      profile?: {
        profileId?: string;
        handle?: string;
        status?: string;
      };
    };

    return { email, betterAuthUserId, claimPayload };
  } finally {
    await preparedAuth.dispose();
  }
}

async function driveAnonymousOnboardingJourney(page: Page, handle: string) {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) throw new Error('DATABASE_URL required for onboarding proof');

  if (isPreviewCertification()) {
    await preparePreviewOnboarding(page);
  } else {
    // Local deterministic control only; deployed Preview uses the existing
    // scoped passage and real server policy, never these local flags.
    await page.addInitScript(installRuntimeAutomationBypass);
    await page.evaluate(installRuntimeAutomationBypass);
    await page.route('**/api/chat', async route => {
      await route.continue({
        headers: {
          ...route.request().headers(),
          'x-jovie-e2e-llm-failure': '1',
        },
      });
    });
  }
  const [openerResponse] = await Promise.all([
    page.waitForResponse(
      candidate =>
        candidate.request().method() === 'POST' &&
        new URL(candidate.url()).pathname === '/api/chat',
      { timeout: 60_000 }
    ),
    page.getByTestId('homepage-primary-cta').click(),
  ]);
  expect(openerResponse.status()).toBe(200);
  await expect(page).toHaveURL(/\/start\?.*starter_prompt=/);
  if (!isPreviewCertification()) {
    await expect
      .poll(
        () =>
          page.evaluate(() => document.documentElement.dataset.e2eMode ?? null),
        {
          message:
            'Local golden path browser did not install its runtime marker',
          timeout: 30_000,
        }
      )
      .toBe('1');
  }
  const input = page.locator('[aria-label="Chat message input" i]');
  await expect(input).toBeVisible({ timeout: 30_000 });
  await expect(input).toBeEditable({ timeout: 60_000 });
  const sendButton = page.getByRole('button', { name: 'Send message' });
  const sendChatMessage = async (text: string) => {
    await fillControlledInputUntilEnabled(input, sendButton, text);
    const [response] = await Promise.all([
      page.waitForResponse(
        candidate =>
          candidate.request().method() === 'POST' &&
          new URL(candidate.url()).pathname === '/api/chat'
      ),
      sendButton.click(),
    ]);
    expect(response.status()).toBe(200);
    await expect(input).toBeEditable({ timeout: 60_000 });
    return response;
  };

  // The product receives the real artist URL and resolves it through the
  // canonical deterministic onboarding engine. No tool event, profile field,
  // or catalog row is synthesized by the test.
  const artistResponse = await sendChatMessage(TEST_SPOTIFY_ARTIST.url);
  expect(artistResponse.headers()['x-onboarding-fallback']).toMatch(
    /^confirm_artist:/
  );
  await expect(
    page
      .getByText(TEST_SPOTIFY_ARTIST.name, { exact: true })
      .filter({ visible: true })
      .first(),
    'Real Spotify artist confirmation did not render the resolved identity'
  ).toBeVisible({ timeout: 60_000 });

  // JOV-9758 guard: value before paywall. The preview shows a real release,
  // a painted portrait and artwork, and no forced caps, before any pricing.
  const previewRail = page
    .locator('[data-testid="onboarding-profile-rail"]')
    .filter({ visible: true })
    .first();
  await expect
    .poll(
      async () =>
        Number((await previewRail.getAttribute('data-catalog-releases')) ?? 0),
      { message: 'Preview showed no real catalog release', timeout: 60_000 }
    )
    .toBeGreaterThanOrEqual(1);
  await expectPreviewIsReal(page.locator('main'), previewRail);
  expect(
    await page.locator('a[href^="/onboarding/checkout"]').count(),
    'A pricing step rendered before the catalog preview'
  ).toBe(0);
  expect(new URL(page.url()).pathname).not.toBe('/onboarding/checkout');
  await captureKeyframe(page, 'catalog-preview');

  const handleResponse = await sendChatMessage('Set my profile handle');
  expect(handleResponse.headers()['x-onboarding-fallback']).toMatch(/^handle:/);
  const handleCard = page.getByTestId('onboarding-handle-check');
  await expect(handleCard).toBeVisible({ timeout: 60_000 });
  // Pen R6As7U: the field sits behind an explicit Change Handle action.
  await handleCard.getByTestId('onboarding-edit-handle').click();
  await handleCard.getByLabel('Edit Proposed Handle').fill(handle);
  await expect(handleCard.getByText('is available')).toBeVisible({
    timeout: 30_000,
  });
  const confirmHandle = handleCard.getByTestId('onboarding-confirm-handle');
  await expect(confirmHandle).toBeEnabled({ timeout: 30_000 });
  const [confirmedHandleResponse] = await Promise.all([
    page.waitForResponse(
      candidate =>
        candidate.request().method() === 'POST' &&
        new URL(candidate.url()).pathname === '/api/chat'
    ),
    confirmHandle.click(),
  ]);
  expect(confirmedHandleResponse.status()).toBe(200);
  // Keep → auth (#26243 / JOV-14011): after accepting the match handle the
  // scripted engine hands off to auth/waitlist/checkout — it must not open
  // the social-link enrichment card again.
  expect(confirmedHandleResponse.headers()['x-onboarding-fallback']).toMatch(
    /^(instant_access|golden_path_admitted|waitlist):/
  );
  await expect(page.getByTestId('onboarding-social-link')).toHaveCount(0);
  await expect(
    page
      .locator('[data-auth-shell-compact="true"]')
      .or(page.getByTestId('chat-propose-checkout-card'))
      .or(page.getByText(/You're in\.|Save your spot\./))
      .first()
  ).toBeVisible({ timeout: 60_000 });

  const confirmedRequestBody = confirmedHandleResponse
    .request()
    .postDataJSON() as {
    messages?: Array<{ id?: string; role?: string }>;
  };
  const confirmedClientMessageId = confirmedRequestBody.messages
    ?.toReversed()
    .find(message => message.role === 'user')?.id;
  expect(
    confirmedClientMessageId,
    'Handle confirmation request did not include a user message id'
  ).toBeTruthy();

  const requestBody = artistResponse.request().postDataJSON() as {
    messages?: Array<{ id?: string; role?: string }>;
  };
  const clientMessageId = requestBody.messages
    ?.toReversed()
    .find(message => message.role === 'user')?.id;
  if (!clientMessageId) {
    throw new Error('Anonymous chat request did not include a user message id');
  }

  const sql = neon(dbUrl);
  const conversationId = await proveAnonymousTranscriptReadback(
    sql,
    clientMessageId
  );

  const readConfirmedTurnConversation = async () => {
    const [proof] = await sql`
      SELECT conversation_id
      FROM chat_messages
      WHERE client_message_id = ${confirmedClientMessageId}
        AND role = 'user'
      ORDER BY created_at DESC
      LIMIT 2
    `;
    return proof?.conversation_id ?? null;
  };

  await expect
    .poll(readConfirmedTurnConversation, {
      message:
        'Handle confirmation forked away from the original anonymous conversation',
      timeout: 30_000,
    })
    .toBe(conversationId);

  const confirmedAssistantMessageId = `assistant:${confirmedClientMessageId}`;

  const readPersistedConfirmedHandle = async () => {
    const [proof] = await sql`
      SELECT event.value -> 'output' ->> 'handle' AS handle
      FROM chat_messages message
      CROSS JOIN LATERAL jsonb_array_elements(
        COALESCE(message.tool_calls, '[]'::jsonb)
      ) AS event(value)
      WHERE message.conversation_id = ${conversationId}
        AND message.client_message_id = ${confirmedAssistantMessageId}
        AND event.value -> 'output' ->> 'action' = 'handle_confirmed'
      ORDER BY message.created_at DESC
      LIMIT 1
    `;
    return proof?.handle ?? null;
  };

  await expect
    .poll(readPersistedConfirmedHandle, {
      message:
        'Confirmed handle was visible but not durable in the claim transcript',
      timeout: 30_000,
    })
    .toBe(handle);
  await expect(input).toHaveAttribute('placeholder', 'Reply to Jovie…');

  return conversationId;
}

async function createFreshUser(page: Page, lockedHandle: string) {
  let lastError: unknown;

  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      return await createFreshUserOnce(page, lockedHandle);
    } catch (error) {
      lastError = error;
      const message = error instanceof Error ? error.message : String(error);
      const lowerMessage = message.toLowerCase();
      const isRetryable =
        lowerMessage.includes('captcha') ||
        lowerMessage.includes('statement timeout') ||
        lowerMessage.includes('canceling statement');
      if (!isRetryable || attempt === 6) {
        throw error;
      }

      await resetAuthStatePreservingOnboardingSession(page.context());
      await page
        .evaluate(() => {
          localStorage.clear();
          sessionStorage.clear();
        })
        .catch(() => {});
      await page.waitForTimeout(2000 * attempt);
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Failed to create Better Auth test user');
}

test.describe('Golden Path: auth -> claim -> catalog -> billing -> return', () => {
  test.describe.configure({ mode: 'serial', retries: 0 });

  // Fresh browser — no inherited auth state
  test.use({ storageState: { cookies: [], origins: [] } });

  // Teardown: release only the bindings of identities this run created. The
  // CI Neon branch is shared with smoke lanes that skip this journey.
  test.afterAll(async () => {
    if (
      !process.env.DATABASE_URL ||
      (isPreviewCertification() && !previewFixturesReady)
    )
      return;
    const teardownSql = neon(process.env.DATABASE_URL);
    const emails = [...GOLDEN_PATH_RUN_EMAILS];
    const cleanup = async () => {
      try {
        await teardownGoldenPathRun(teardownSql, emails);
      } finally {
        if (isPreviewCertification())
          await cleanupPreviewGoldenPathInvitations(
            async (query, params) => teardownSql.query(query, params),
            PREVIEW_INVITATIONS
          );
      }
    };
    if (isPreviewCertification())
      await proveClaimReset(process.env.DATABASE_URL, emails, cleanup);
    else await cleanup();
  });

  test.beforeEach(() => {
    if (isPreviewCertification()) {
      assertPreviewCertificationReady();
      previewFixturesReady = true;
    }
    if (IS_LOCAL_AUTH_BYPASS) {
      if (IS_REQUIRED_GOLDEN_PATH) {
        throw new Error(
          'Required Golden Path refuses the smoke auth bypass identity'
        );
      }
      test.skip(
        true,
        'Golden path requires the dedicated real-auth lane, not the smoke auth bypass'
      );
    }

    if (!hasRealEnv()) {
      if (IS_REQUIRED_GOLDEN_PATH) {
        throw new Error('Required Golden Path is missing its real database');
      }
      test.skip(true, 'Better Auth/DB env vars not configured');
    }

    if (
      IS_REQUIRED_GOLDEN_PATH &&
      !isPreviewCertification() &&
      process.env.E2E_TEST_MODE !== '1'
    ) {
      throw new Error('Required Golden Path is missing deterministic OTP mode');
    }
  });

  test('completes one identity from provider recovery through revoked return', async ({
    page,
    browser,
  }) => {
    let track: 'paid' | 'controls' | null = null;
    if (isPreviewCertification()) {
      const selected = process.env.GOLDEN_PATH_CHECKOUT_TRACK;
      if (selected !== 'paid' && selected !== 'controls') {
        throw new Error(
          'Preview Checkout certification requires a paid or controls track'
        );
      }
      track = selected;
    }
    TEST_SPOTIFY_ARTIST = await selectGoldenPathArtist(
      neon(process.env.DATABASE_URL!),
      track
    );

    test.setTimeout(900_000);
    const trackingFixture = await interceptGoldenPathTrackingCalls(page);
    // JOV-5489: keyframes for the recorded visual review (no-op unless enabled).
    watchKeyframeErrors(page);

    await preparePreviewLanding(page);
    await page.goto('/', {
      waitUntil: 'domcontentloaded',
      timeout: 30_000,
    });

    // The certified homepage (JOV-5864) routes onboarding through /start chat.
    // The hero's conversion control carries the homepage-primary-cta testid in
    // both certified states: the name search when open, or the waitlist-gated
    // Request access link while prelaunch (JOV-6794) — never a command center.
    await expect(page.getByTestId('homepage-primary-cta')).toBeVisible({
      timeout: 20_000,
    });
    await captureKeyframe(page, 'home');

    // STEP 2: Start the canonical anonymous chat journey
    const randomSuffix = Math.random().toString(36).slice(2, 8);
    const uniqueHandle = `t${Date.now().toString(36)}${randomSuffix}`;
    const conversationId = await driveAnonymousOnboardingJourney(
      page,
      uniqueHandle
    );
    // The real /start rail must expose its full preview at the hosted desktop
    // viewport, regardless of the selected artist's optional enrichment copy.
    const profilePreview = page.getByTestId('onboarding-profile-rail');
    const importedPreviewText = await profilePreview.innerText();
    const onboardingCookies = (await page.context().cookies()).filter(
      cookie => cookie.name === 'jovie_onboarding_session'
    );
    await expect(profilePreview).toBeInViewport({ ratio: 1 });
    await profilePreview.focus();
    await expect(profilePreview).toBeFocused();
    await page.keyboard.press('End');
    await expect
      .poll(
        () =>
          profilePreview.evaluate(element =>
            Math.abs(
              element.scrollHeight - element.clientHeight - element.scrollTop
            )
          ),
        { message: 'Preview bottom remains unreachable after pressing End' }
      )
      .toBeLessThanOrEqual(1);
    await page.keyboard.press('Home');
    await expect(
      profilePreview.getByTestId('onboarding-profile-preview-badge')
    ).toBeInViewport({ ratio: 1 });
    await profilePreview.evaluate(element => {
      if (element instanceof HTMLElement) element.blur();
    });
    await captureKeyframe(page, 'anonymous-chat');

    // STEP 3: Create account
    const sql = neon(process.env.DATABASE_URL!);
    const databaseRole = decodeURIComponent(
      new URL(process.env.DATABASE_URL!).username
    );
    const [databaseContract] = await sql`
      SELECT current_user AS role,
             current_schema() AS schema,
             to_regclass('public.users') IS NOT NULL AS "hasUsers",
             to_regclass('public.creator_profiles') IS NOT NULL AS "hasProfiles",
             to_regclass('public.user_profile_claims') IS NOT NULL AS "hasClaims",
             to_regclass('public.stripe_webhook_events') IS NOT NULL AS "hasStripeEvents"
    `;
    expect(databaseContract).toMatchObject({
      role: databaseRole,
      schema: 'public',
      hasUsers: true,
      hasProfiles: true,
      hasClaims: true,
      hasStripeEvents: true,
    });
    const conflictingProfiles = await sql`
      SELECT cp.id, cp.username_normalized, u.email
      FROM creator_profiles cp
      INNER JOIN users u ON u.id = cp.user_id
      WHERE cp.spotify_id = ${TEST_SPOTIFY_ARTIST.id}
    `;
    expect(
      conflictingProfiles,
      `Protected Golden Path fixture is already owned; refusing to detach ${TEST_SPOTIFY_ARTIST.id}: ${JSON.stringify(conflictingProfiles)}`
    ).toHaveLength(0);

    await exerciseGoogleProviderRecovery(page);
    const { email, betterAuthUserId, claimPayload } = await createFreshUser(
      page,
      uniqueHandle
    );

    // Keep → auth already persisted a terminal proposeNextStep before signup.
    // With operator approval recorded before the claim response, the mount
    // claim may materialize the profile and authorize checkout (JOV-14011).
    expect(claimPayload).toMatchObject({
      claimed: 1,
      conversationId,
      readyForCheckout: true,
      profile: { handle: uniqueHandle },
    });
    expect(claimPayload.profile?.profileId).toBeTruthy();

    const readClaimedProfileProof = async () => {
      const [proof] = await sql`
        SELECT cp.id,
               cp.spotify_id AS "spotifyId",
               cp.spotify_url AS "spotifyUrl",
               cp.display_name AS "displayName",
               cp.avatar_url AS "avatarUrl",
               cp.is_public AS "isPublic",
               cp.is_claimed AS "isClaimed",
               cp.onboarding_completed_at AS "onboardingCompletedAt",
               cp.settings #>> '{onboarding,selectedSpotifyArtistId}' AS "selectedSpotifyArtistId",
               u.id AS "appUserId",
               u.active_profile_id AS "activeProfileId",
               c.user_id AS "conversationUserId",
               c.creator_profile_id AS "conversationProfileId",
               (
                 SELECT upc.id
                 FROM user_profile_claims upc
                 WHERE upc.user_id = u.id
                   AND upc.creator_profile_id = cp.id
                   AND upc.role = 'owner'
                 ORDER BY upc.created_at ASC
                 LIMIT 1
               ) AS "ownerClaimId",
               (
                 SELECT COUNT(*)::int
                 FROM user_profile_claims upc
                 WHERE upc.user_id = u.id
                   AND upc.creator_profile_id = cp.id
                   AND upc.role = 'owner'
               ) AS "ownerClaimCount"
        FROM creator_profiles cp
        INNER JOIN users u ON u.id = cp.user_id
        INNER JOIN chat_conversations c ON c.id = ${conversationId}
        WHERE u.better_auth_user_id = ${betterAuthUserId}
          AND cp.username_normalized = ${uniqueHandle}
      `;
      return proof ?? null;
    };

    await expect
      .poll(readClaimedProfileProof, {
        message:
          'Claim did not persist the real Spotify identity and exact owner links',
        timeout: 60_000,
      })
      .toMatchObject({
        spotifyId: TEST_SPOTIFY_ARTIST.id,
        spotifyUrl: TEST_SPOTIFY_ARTIST.url,
        displayName: TEST_SPOTIFY_ARTIST.name,
        avatarUrl: expect.stringMatching(/^https?:\/\//),
        isPublic: true,
        isClaimed: true,
        onboardingCompletedAt: expect.anything(),
        selectedSpotifyArtistId: TEST_SPOTIFY_ARTIST.id,
        ownerClaimCount: 1,
        ownerClaimId: expect.any(String),
      });
    const claimedProfile = await readClaimedProfileProof();
    expect(claimedProfile).not.toBeNull();
    const profileId = claimedProfile?.id as string;
    const appUserId = claimedProfile?.appUserId as string;
    const claimId = claimedProfile?.ownerClaimId as string;
    expect(appUserId).toBeTruthy();
    expect(claimId).toBeTruthy();
    expect(claimedProfile?.activeProfileId).toBe(profileId);
    expect(claimedProfile?.conversationProfileId).toBe(profileId);
    expect(claimedProfile?.conversationUserId).toBe(claimedProfile?.appUserId);

    const previewCertification = isPreviewCertification();
    if (!previewCertification) {
      await visitGoldenPathDashboard(page);
      await captureKeyframe(page, 'dashboard');
      await page.goto(APP_ROUTES.RELEASES, {
        waitUntil: 'domcontentloaded',
        timeout: 90_000,
      });
    }

    // JOV-9758 / JOV-9771: the real onboarding import must land without a
    // manual Spotify sync. In Preview, leave the browser on the automatic
    // offer so the journey can prove its first impression before navigating.
    await expect
      .poll(
        async () => {
          const [proof] = await sql`
            SELECT COUNT(DISTINCT r.id)::int AS "releaseCount",
                   COUNT(DISTINCT rt.id)::int AS "trackCount",
                   COUNT(DISTINCT pl.id) FILTER (
                     WHERE pl.provider_id = 'spotify'
                       AND pl.source_type = 'ingested'
                       AND pl.url LIKE 'https://open.spotify.com/album/%'
                   )::int AS "spotifyProviderCount",
                   COUNT(DISTINCT r.id) FILTER (
                     WHERE r.source_type <> 'ingested'
                   )::int AS "wrongReleaseCount",
                   COUNT(DISTINCT r.id) FILTER (
                     WHERE cp.spotify_id IS DISTINCT FROM ${TEST_SPOTIFY_ARTIST.id}::text
                   )::int AS "wrongArtistOwnerCount",
                   COUNT(DISTINCT rt.id) FILTER (
                     WHERE rt.source_type <> 'ingested'
                       OR rec.creator_profile_id <> ${profileId}
                   )::int AS "wrongTrackCount"
            FROM discog_releases r
            INNER JOIN creator_profiles cp ON cp.id = r.creator_profile_id
            LEFT JOIN discog_release_tracks rt ON rt.release_id = r.id
            LEFT JOIN discog_recordings rec ON rec.id = rt.recording_id
            LEFT JOIN provider_links pl ON pl.release_id = r.id
            WHERE r.creator_profile_id = ${profileId}
              AND r.deleted_at IS NULL
          `;
          return {
            ...proof,
            ready:
              Number(proof?.releaseCount ?? 0) > 0 &&
              Number(proof?.trackCount ?? 0) > 0 &&
              Number(proof?.spotifyProviderCount ?? 0) > 0 &&
              proof?.wrongReleaseCount === 0 &&
              proof?.wrongArtistOwnerCount === 0 &&
              proof?.wrongTrackCount === 0,
          };
        },
        {
          message:
            'Real Spotify import did not persist an owned release, track, and provider link',
          timeout: 180_000,
          intervals: [2_000, 5_000, 10_000],
        }
      )
      .toMatchObject({
        ready: true,
        wrongReleaseCount: 0,
        wrongArtistOwnerCount: 0,
        wrongTrackCount: 0,
      });
    const [importedRelease] = await sql`
      SELECT r.title, r.slug, pl.url AS "spotifyUrl"
      FROM discog_releases r
      INNER JOIN provider_links pl
        ON pl.release_id = r.id AND pl.provider_id = 'spotify'
      WHERE r.creator_profile_id = ${profileId}
        AND r.source_type = 'ingested'
        AND r.deleted_at IS NULL
      ORDER BY r.release_date DESC NULLS LAST, r.created_at DESC
      LIMIT 1
    `;
    expect(importedRelease, 'Imported catalog proof disappeared').toBeTruthy();
    if (previewCertification) {
      await proveClaimFreeAndOfferCone({
        appUserId,
        betterAuthUserId,
        browser,
        claimId,
        conversationId: String(conversationId),
        databaseUrl: process.env.DATABASE_URL!,
        email,
        handle: uniqueHandle,
        page,
        profileId,
        spotifyArtistId: TEST_SPOTIFY_ARTIST.id,
        artistName: TEST_SPOTIFY_ARTIST.name,
        previewText: importedPreviewText,
        importedReleaseTitle: String(importedRelease.title),
        onboardingCookies,
      });
      await visitGoldenPathDashboard(page);
      await captureKeyframe(page, 'dashboard');
    }

    if (process.env.GOLDEN_PATH_KEYFRAME_DIR) {
      await page.goto(APP_ROUTES.RELEASES, {
        waitUntil: 'domcontentloaded',
        timeout: 90_000,
      });
      await captureKeyframe(page, 'releases-imported');
    }

    // Verify the newly created user is visible in the admin dashboard.
    if (hasAdminCredentials()) {
      const adminContext = await browser.newContext();
      const adminPage = await adminContext.newPage();

      try {
        await ensureSignedInUser(adminPage, getAdminCredentials());

        await adminPage.goto(APP_ROUTES.ADMIN_OPS, {
          waitUntil: 'domcontentloaded',
          timeout: 30_000,
        });
        await expect(
          adminPage.locator('[data-testid="hud-admin-page"]')
        ).toBeVisible({ timeout: 30_000 });
        await expect(
          adminPage.locator('[data-testid="tim-action-required"]')
        ).toBeVisible({
          timeout: 30_000,
        });

        const usersParams = new URLSearchParams({
          view: 'users',
          q: uniqueHandle,
        });
        await adminPage.goto(
          `${APP_ROUTES.ADMIN_USERS}?${usersParams.toString()}`,
          {
            waitUntil: 'domcontentloaded',
            timeout: 30_000,
          }
        );

        await expect(
          adminPage.getByText(`@${uniqueHandle}`).first()
        ).toBeVisible({ timeout: 30_000 });
      } finally {
        await adminContext.close().catch(() => undefined);
      }
    } else {
      console.warn(
        '[golden-path] Skipping admin dashboard verification — no admin credentials configured'
      );
    }

    // STEP 8: First value — the artist's public profile is LIVE
    // Reverse-trial pricing means there is no paywall between signup and
    // value: the artist's first "win" is a live, public, shareable profile
    // with their music imported. Render it as an anonymous fan would —
    // fresh browser context, no auth — the way a real fan clicking a link
    // in bio would land here.
    // Test-account profiles 404 publicly by policy (lib/profile/test-profile-policy).
    // This run must render its own profile as a fan, so mark just this profile
    // directly-viewable; afterAll teardown unpublishes it.
    await sql`
      UPDATE creator_profiles
      SET settings = coalesce(settings, '{}'::jsonb) || '{"testProfileDirectUrlExempt": true}'::jsonb
      WHERE username_normalized = ${uniqueHandle.toLowerCase()}
    `;
    const fanContext = await browser.newContext({
      storageState: { cookies: [], origins: [] },
    });
    const fanPage = await fanContext.newPage();
    watchKeyframeErrors(fanPage);
    await interceptGoldenPathTrackingCalls(fanPage);

    try {
      await preparePreviewLanding(fanPage);
      await expect(async () => {
        const response = await fanPage.goto(`/${uniqueHandle}?mode=listen`, {
          waitUntil: 'domcontentloaded',
          timeout: 60_000,
        });
        expect(
          response?.status() ?? 0,
          'Public profile did not render live'
        ).toBe(200);

        // The h1 must render the imported artist's real display name (not
        // just any non-empty heading), so this can't pass on a placeholder
        // or unrelated page.
        const h1 = fanPage.locator('h1').first();
        await expect(h1, 'Artist name missing on public profile').toBeVisible({
          timeout: 10_000,
        });
        await expect(
          h1,
          'Artist name does not match imported artist'
        ).toHaveText(TEST_SPOTIFY_ARTIST.name, { timeout: 10_000 });

        await expect(
          fanPage
            .getByText(String(importedRelease?.title), { exact: true })
            .first(),
          'Imported release title is missing from the public profile'
        ).toBeVisible({ timeout: 10_000 });

        // Match the exact release-provider URL persisted by the real import;
        // a generic artist-level Spotify button cannot satisfy this proof.
        // The canonical profile composition keeps fans inside Jovie first:
        // release rows open /{handle}/{releaseSlug}, and the exact provider
        // destination lives on that release page with tracking parameters.
        const releasePath = `/${uniqueHandle}/${String(importedRelease?.slug)}`;
        const releaseLink = fanPage
          .locator(`a[href="${releasePath}"]`)
          .filter({ hasText: String(importedRelease?.title) })
          .first();
        await expect(
          releaseLink,
          'Imported release does not link to its canonical Jovie release page'
        ).toBeVisible({ timeout: 10_000 });
        await releaseLink.click();
        await expect(fanPage).toHaveURL(
          new RegExp(`${releasePath.replaceAll('/', '\\/')}(?:\\?.*)?$`),
          { timeout: 30_000 }
        );

        await expect(
          fanPage
            .locator(`a[href^="${String(importedRelease?.spotifyUrl)}"]`)
            .first(),
          'Imported Spotify release link is not live on the release page'
        ).toBeVisible({ timeout: 10_000 });
      }).toPass({
        timeout: 180_000,
        intervals: [5_000, 10_000, 20_000],
      });
      if (process.env.GOLDEN_PATH_KEYFRAME_DIR) {
        await captureKeyframe(fanPage, 'release-page');
        await fanPage.goto(`/${uniqueHandle}`, {
          waitUntil: 'domcontentloaded',
          timeout: 60_000,
        });
        await captureKeyframe(fanPage, 'public-profile');
        const mobileContext = await browser.newContext({
          storageState: { cookies: [], origins: [] },
          viewport: { width: 390, height: 844 },
          isMobile: true,
          hasTouch: true,
        });
        try {
          const mobilePage = await mobileContext.newPage();
          watchKeyframeErrors(mobilePage);
          await preparePreviewLanding(mobilePage);
          await mobilePage.goto(`/${uniqueHandle}`, {
            waitUntil: 'domcontentloaded',
            timeout: 60_000,
          });
          await captureKeyframe(mobilePage, 'public-profile-mobile');
        } finally {
          await mobileContext.close();
        }
      }
    } finally {
      await fanContext.close();
    }

    // Use this admitted identity for the actual Home shell. Controlled Insight
    // presentation does not certify Pro entitlement or a verified success claim.
    if (!isPreviewCertification()) await verifyHomeWelcome(page);
    await expect
      .poll(trackingFixture.getAcceptedNavigationPostCount, {
        message:
          'Golden Path did not exercise its validated navigation telemetry sink',
        timeout: 5_000,
      })
      .toBeGreaterThan(0);
    await test.info().attach('golden-path-navigation-telemetry', {
      contentType: 'application/json',
      body: JSON.stringify({
        acceptedPosts: trackingFixture.getAcceptedNavigationPostCount(),
      }),
    });

    // The Preview jobs claim distinct artists and accounts. Each continues
    // Checkout with the exact identity proved in its own browser.
    const previewJourneys = {
      paid: completeCertifiedPaidJourney,
      controls: completeCertifiedCheckoutControls,
    };
    const completeBilling = track
      ? previewJourneys[track]
      : completeGoldenPathBillingJourney;
    await completeBilling({
      appUserId,
      betterAuthUserId,
      browser,
      claimId,
      conversationId: String(conversationId),
      databaseUrl: process.env.DATABASE_URL!,
      email,
      handle: uniqueHandle,
      page,
      profileId,
      spotifyArtistId: TEST_SPOTIFY_ARTIST.id,
    });
  });
});

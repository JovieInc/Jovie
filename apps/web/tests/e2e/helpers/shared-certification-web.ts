import { neon } from '@neondatabase/serverless';
import { expect, type Page } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import { HOMEPAGE_EDITORIAL_COPY } from '@/data/homepageEditorialCopy';
import { getClaimProfileIntent } from '@/data/marketingCtaIntents';
import { OFFER } from '@/lib/billing/offer/offer';
import {
  getPublicPriceClaim,
  PRO_TRIAL_TRUTH,
} from '@/lib/billing/offer-truth';
import {
  SHARED_E2E_ARTIST_POOL,
  selectUnclaimedCertArtist,
} from '@/lib/synthetic/prodcert-artist-fixture';
import { PRODCERT_NEW_USER_EMAIL_PATTERN } from '@/lib/synthetic/prodcert-identities';
import { waitForProductionAuthOtp } from '@/lib/synthetic/production-auth-otp';
import {
  assertCanaryClaimProof,
  assertCatalogAnswer,
} from '../../../../../scripts/golden-path-walk/flow-certified-web.mjs';
import { teardownGoldenPathRun } from './claim-dogfood-fixtures';
import { completeCertifiedPaidJourney } from './golden-path-paid-checkout';
import {
  assertPreviewCertificationReady,
  preparePreviewLanding,
  preparePreviewOnboarding,
} from './golden-path-preview';
import {
  getBillingStatus,
  getRequiredStripeTestContext,
} from './stripe-helpers';

interface Claim {
  origin: string;
  email: string;
  handle: string;
  profileId: string;
  conversationId: string;
}
interface Artist {
  spotifyId: string;
  name: string;
  url: string;
}
interface Owned extends Claim {
  appUserId: string;
  betterAuthUserId: string;
  claimId: string;
  spotifyArtistId: string;
  release: { title: string; slug: string; spotifyUrl: string };
}

function database() {
  if (!process.env.DATABASE_URL)
    throw new Error('Certification requires its isolated DATABASE_URL');
  return neon(process.env.DATABASE_URL);
}

export async function prepare({
  page,
  account,
  origin,
}: {
  page: Page;
  account: { email: string };
  origin: string;
}) {
  expect(assertPreviewCertificationReady()).toBe(origin);
  expect(account.email).toMatch(PRODCERT_NEW_USER_EMAIL_PATTERN);
  await getRequiredStripeTestContext();
  const sql = database();
  const [existing] =
    await sql`SELECT id FROM users WHERE LOWER(email)=LOWER(${account.email}) LIMIT 1`;
  if (existing)
    throw new Error(
      'Certification signup requires a fresh owned canary; existing identities cannot be repurposed'
    );
  const artist = await selectUnclaimedCertArtist(
    SHARED_E2E_ARTIST_POOL,
    async spotifyId => {
      const rows =
        await sql`SELECT id FROM creator_profiles WHERE spotify_id=${spotifyId} LIMIT 1`;
      return rows.length > 0;
    }
  );
  await preparePreviewOnboarding(page);
  return { artist, dispose: () => teardownGoldenPathRun(sql, [account.email]) };
}

export function otp(email: string, startedAtMs: number) {
  assertPreviewCertificationReady();
  return waitForProductionAuthOtp({ email, startedAtMs });
}

export async function verifyHomepage(page: Page) {
  await expect(
    page.getByRole('heading', {
      level: 1,
      name: HOMEPAGE_EDITORIAL_COPY.hero.headline,
      exact: true,
    })
  ).toBeVisible();
  // The hero headline is locked. Subhead/story slots are published content;
  // asserting an old code default would reject legitimate current copy.
  const intent = getClaimProfileIntent();
  await expect(page.getByTestId('homepage-primary-cta')).toHaveText(
    intent.label
  );
  await expect(page.getByTestId('homepage-primary-cta')).toHaveAttribute(
    'href',
    intent.href
  );
}

/** Same Better Auth session, exact chosen handle, one owner claim and bound conversation. */
export async function verifyClaim({
  page,
  claim,
  artist,
}: {
  page: Page;
  claim: Claim;
  artist: Artist;
}): Promise<Owned> {
  expect(assertPreviewCertificationReady()).toBe(claim.origin);
  expect(claim.conversationId).toBeTruthy();
  const sessionResponse = await page.request.get(
    `${claim.origin}/api/auth/get-session`
  );
  expect(sessionResponse.status()).toBe(200);
  const session = await sessionResponse.json();
  expect(session.user?.email?.toLowerCase()).toBe(claim.email.toLowerCase());
  expect(session.user?.id).toBeTruthy();
  const sql = database();
  const [owner] = await sql`
    SELECT u.id AS "appUserId", u.better_auth_user_id AS "betterAuthUserId",
      u.active_profile_id AS "activeProfileId", cp.username_normalized AS handle,
      cp.spotify_id AS "spotifyArtistId", cp.display_name AS "artistName",
      cp.is_public AS "isPublic", cp.is_claimed AS "isClaimed",
      c.user_id AS "conversationUserId", c.creator_profile_id AS "conversationProfileId",
      (SELECT count(*)::int FROM user_profile_claims pc WHERE pc.user_id=u.id
        AND pc.creator_profile_id=cp.id AND pc.role='owner') AS "claimCount",
      (SELECT pc.id FROM user_profile_claims pc WHERE pc.user_id=u.id
        AND pc.creator_profile_id=cp.id AND pc.role='owner' LIMIT 1) AS "claimId"
    FROM users u JOIN creator_profiles cp ON cp.user_id=u.id AND cp.id=${claim.profileId}
      JOIN chat_conversations c ON c.id=${claim.conversationId}
    WHERE u.better_auth_user_id=${session.user.id} AND LOWER(u.email)=LOWER(${claim.email})
  `;
  assertCanaryClaimProof(owner, session, claim, artist);
  if (!owner) {
    throw new Error('Claim owner row missing after canary proof');
  }
  const readRelease = async () => {
    const [release] = await sql`
      SELECT r.title, r.slug, pl.url AS "spotifyUrl"
      FROM discog_releases r JOIN provider_links pl ON pl.release_id=r.id
      WHERE r.creator_profile_id=${claim.profileId} AND r.source_type='ingested'
        AND r.deleted_at IS NULL AND pl.provider_id='spotify' AND pl.source_type='ingested'
        AND pl.url LIKE 'https://open.spotify.com/album/%'
        AND EXISTS (SELECT 1 FROM discog_release_tracks rt JOIN discog_recordings rec
          ON rec.id=rt.recording_id WHERE rt.release_id=r.id AND rt.source_type='ingested'
          AND rec.creator_profile_id=${claim.profileId})
      ORDER BY r.release_date DESC NULLS LAST, r.created_at DESC LIMIT 1
    `;
    return release ?? null;
  };
  await expect.poll(readRelease, { timeout: 180_000 }).toMatchObject({
    title: expect.any(String),
    slug: expect.any(String),
    spotifyUrl: expect.stringMatching(/^https:\/\/open\.spotify\.com\/album\//),
  });
  const release = await readRelease();
  if (!release?.title || !release.slug || !release.spotifyUrl)
    throw new Error('Real imported release proof is missing');
  return {
    ...claim,
    appUserId: String(owner.appUserId),
    betterAuthUserId: session.user.id,
    claimId: String(owner.claimId),
    spotifyArtistId: artist.spotifyId,
    release: {
      title: String(release.title),
      slug: String(release.slug),
      spotifyUrl: String(release.spotifyUrl),
    },
  };
}

export async function verifyArtist({
  page,
  owned,
  artist,
}: {
  page: Page;
  owned: Owned;
  artist: Artist;
}) {
  await expect(
    page
      .getByText(artist.name, { exact: true })
      .filter({ visible: true })
      .first()
  ).toBeVisible();
  await expect(
    page
      .getByText(owned.release.title, { exact: true })
      .filter({ visible: true })
      .first()
  ).toBeVisible();
}

/** Reverse trial is an app entitlement, never a free Stripe Checkout trial. */
export async function verifyOffer({
  page,
  config,
  owned,
}: {
  page: Page;
  config: {
    paidOutcome: {
      price: number;
      currency: string;
      interval: string;
      trialDays: number;
    };
  };
  owned: Owned;
}) {
  expect(config.paidOutcome).toMatchObject({
    price: OFFER.plans.pro.amountCents / 100,
    currency: OFFER.currency.toUpperCase(),
    interval: OFFER.plans.pro.interval,
    trialDays: OFFER.trial.days,
  });
  expect(OFFER.trial).toMatchObject({
    mechanism: 'entitlement',
    requiresCard: false,
    chargedAutomatically: false,
    endsInto: 'free',
  });
  expect(OFFER.checkout).toMatchObject({
    trialPeriodDays: 0,
    chargedAt: 'checkout',
  });
  await page.goto(`${owned.origin}/pricing`, { waitUntil: 'domcontentloaded' });
  const pro = getPublicPriceClaim('pro');
  const free = getPublicPriceClaim('free');
  const proCard = page.getByTestId('marketing-pricing-plan-pro');
  await expect(
    proCard.getByText(pro.displayName, { exact: true })
  ).toBeVisible();
  await expect(proCard).toContainText(pro.priceLabel);
  await expect(
    page
      .getByTestId('marketing-pricing-plan-free')
      .getByText(free.displayName, { exact: true })
  ).toBeVisible();
  // This intentionally fails if the configured trial has no rendered offer.
  // The adapter never adds trial copy, starts a trial, or silently drops it.
  await expect(page.getByText(PRO_TRIAL_TRUTH, { exact: true })).toBeVisible();
}

/** Open the exact imported release; a generic artist Spotify link cannot pass. */
export async function verifyPublicRelease({
  page,
  owned,
  artist,
}: {
  page: Page;
  owned: Owned;
  artist: Artist;
}) {
  // An owner's authenticated 200 is not proof that fans can open the profile.
  // Use the existing Preview admission without copying any Better Auth state.
  const browser = page.context().browser();
  if (!browser)
    throw new Error('Public verification requires the shared browser');
  const fanContext = await browser.newContext({
    baseURL: owned.origin,
    storageState: { cookies: [], origins: [] },
  });
  try {
    const fan = await fanContext.newPage();
    await preparePreviewLanding(fan);
    const response = await fan.goto(
      `${owned.origin}/${owned.handle}?mode=listen`,
      { waitUntil: 'domcontentloaded' }
    );
    expect(response?.status()).toBe(200);
    await expect(
      fan.getByRole('heading', { level: 1, name: artist.name, exact: true })
    ).toBeVisible();
    await fan
      .locator(`a[href="/${owned.handle}/${owned.release.slug}"]`)
      .filter({ hasText: owned.release.title })
      .first()
      .click();
    await fan.waitForURL(
      url =>
        url.origin === owned.origin &&
        url.pathname === `/${owned.handle}/${owned.release.slug}`
    );
    await expect(
      fan.getByText(owned.release.title, { exact: true }).first()
    ).toBeVisible();
    await expect(
      fan.locator(`a[href^="${owned.release.spotifyUrl}"]`).first()
    ).toBeVisible();
  } finally {
    await fanContext.close();
  }
  expect(new URL(page.url()).pathname).toBe(`/${owned.handle}`);
  await expect(
    page.getByRole('heading', { level: 1, name: artist.name, exact: true })
  ).toBeVisible();
  const path = `/${owned.handle}/${owned.release.slug}`;
  await page
    .locator(`a[href="${path}"]`)
    .filter({ hasText: owned.release.title })
    .first()
    .click();
  await page.waitForURL(
    url => url.origin === owned.origin && url.pathname === path
  );
  await expect(
    page.getByText(owned.release.title, { exact: true }).first()
  ).toBeVisible();
  const link = page.locator(`a[href^="${owned.release.spotifyUrl}"]`).first();
  await expect(link).toBeVisible();
  const href = await link.getAttribute('href');
  if (!href) throw new Error('Spotify release link is missing href');
  const target = new URL(href);
  const expected = new URL(owned.release.spotifyUrl);
  expect(target.origin + target.pathname).toBe(
    expected.origin + expected.pathname
  );
  // Ask for a fact we already read from the real import; the prompt omits its
  // value so an echoed prompt, quota wall or generic response cannot satisfy it.
  await page.goto(`${owned.origin}${APP_ROUTES.CHAT}`, {
    waitUntil: 'domcontentloaded',
  });
  const composer = page.locator(
    '[data-testid="chat-composer-surface"][data-interactive-ready="true"]'
  );
  const input = composer.getByRole('textbox', { name: /chat message input/i });
  await expect(input).toBeVisible();
  const replies = page.getByTestId('chat-message-reply');
  const count = await replies.count();
  await input.fill(
    'What is the title of my most recent release? Reply only with the exact release title, without extra words.'
  );
  const [response] = await Promise.all([
    page.waitForResponse(
      candidate =>
        candidate.request().method() === 'POST' &&
        new URL(candidate.url()).origin === owned.origin &&
        new URL(candidate.url()).pathname === '/api/chat'
    ),
    composer.getByRole('button', { name: 'Send message', exact: true }).click(),
  ]);
  expect(response.status()).toBe(200);
  await expect(async () => {
    expect(await replies.count()).toBeGreaterThan(count);
    assertCatalogAnswer(await replies.last().innerText(), owned.release.title);
  }).toPass({ timeout: 60_000 });
  // Keep the configured first-value frame on the exact public release. Its
  // preceding chat interaction remains in the shared recorder's same-page video.
  await page.goto(`${owned.origin}${path}`, { waitUntil: 'domcontentloaded' });
  await expect(
    page.getByText(owned.release.title, { exact: true }).first()
  ).toBeVisible();
}

/** Reuse the canonical actual-payment proof; never synthesize a webhook or grant. */
export async function completePaid({
  page,
  owned,
  onPaidOutcome,
}: {
  page: Page;
  owned: Owned;
  onPaidOutcome: () => Promise<void>;
}) {
  const browser = page.context().browser();
  if (!browser) throw new Error('Shared walk requires its real browser');
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('Certification requires its isolated DATABASE_URL');
  }
  await completeCertifiedPaidJourney({
    page,
    browser,
    ...owned,
    databaseUrl,
    onPaidOutcome: async ({ taskTitle }) => {
      // The shared recorder records its original page, not the fresh-session
      // page used by the canonical proof. Show the same paid task on that page.
      await page.goto(`${owned.origin}${APP_ROUTES.TASKS}`, {
        waitUntil: 'domcontentloaded',
      });
      expect(await getBillingStatus(page)).toMatchObject({
        isPro: true,
        plan: 'pro',
      });
      const workspace = page
        .getByTestId('tasks-workspace')
        .filter({ visible: true });
      await expect(
        workspace.getByText(taskTitle, { exact: true }).first()
      ).toBeVisible();
      await onPaidOutcome();
    },
    attachArtifact: async (name, attachment) => {
      // The shared walker owns the output directory. Preserve the canonical
      // provider proof in runner stderr instead of requiring test.info().
      // These log lines are not attached or signed walk evidence.
      process.stderr.write(`${name}: ${attachment.body}\n`);
    },
  });
}

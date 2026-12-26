import { neon } from '@neondatabase/serverless';
import { type BrowserContext, expect, type Page } from '@playwright/test';
import { z } from 'zod';
import { APP_ROUTES, buildLibraryViewRoute } from '@/constants/routes';
import { requireClaim } from '@/lib/billing/offer/claims';
import { DEFAULT_ONBOARDING_RETURN_TO } from '@/lib/onboarding/return-to';
import {
  certStep,
  certStepBlocked,
  recordCertCapabilities,
} from '../utils/prod-cert-steps';
import { getBillingStatus } from './billing-status';
import { captureBranch } from './flow-storyboard';
import type { GoldenPathBillingContext } from './golden-path-billing';

export const CLAIM_CONE_CHECKS = [
  'cone-claim-intent-survives-auth',
  'cone-claim-imported-state-preserved',
  'cone-claim-refresh-back-retry-recoverable',
  'cone-claim-duplicate-ownership-prevented',
  'claim-journey-reset-readback',
] as const;
export const FREE_CONE_CHECKS = [
  'cone-free-ownership-understood',
  'cone-free-no-reentry-imported-info',
] as const;
export const OFFER_CONE_CHECKS = [
  'cone-offer-context-skippable',
  'cone-offer-free-state-not-falsely-degraded',
  'cone-offer-one-time-state-correct',
] as const;
recordCertCapabilities({
  claim: CLAIM_CONE_CHECKS,
  onboarding: FREE_CONE_CHECKS,
  checkout: OFFER_CONE_CHECKS,
});

interface ConeContext extends GoldenPathBillingContext {
  readonly artistName: string;
  readonly previewText: string;
  readonly importedReleaseTitle: string;
  readonly onboardingCookies: Awaited<ReturnType<BrowserContext['cookies']>>;
}

export async function visitGoldenPathDashboard(page: Page) {
  await expect(async () => {
    const response = await page.goto(APP_ROUTES.CHAT, {
      waitUntil: 'commit',
      timeout: 90_000,
    });

    expect(
      response?.status() ?? 0,
      'Dashboard route should respond after profile completion'
    ).toBeLessThan(400);
  }).toPass({
    timeout: 240_000,
    intervals: [5_000, 10_000, 20_000],
  });

  const currentUrl = page.url();
  expect(
    currentUrl,
    'Redirected to onboarding — profile not saved'
  ).not.toContain('/onboarding');
  expect(currentUrl, 'Redirected to signin — auth lost').not.toContain(
    '/sign-in'
  );
}

export function assertImportedReleasesLocation(url: string, origin: string) {
  expect(new URL(url).href).toBe(
    new URL(buildLibraryViewRoute('releases'), origin).href
  );
}

function welcomeRoute(id: string) {
  return `${APP_ROUTES.CHAT}/${encodeURIComponent(id)}?panel=profile&from=onboarding`;
}

export function isOwnedWelcomeChatLocation(
  url: URL,
  origin: string,
  id: string
) {
  return url.href === new URL(welcomeRoute(id), origin).href;
}

export async function proveWelcomeChat(
  sql: ReturnType<typeof neon<false, false>>,
  origin: string,
  context: Pick<
    ConeContext,
    'page' | 'appUserId' | 'profileId' | 'conversationId'
  >
) {
  const { page, appUserId, profileId, conversationId } = context;
  const [response] = await Promise.all([
    page.waitForResponse(
      r =>
        r.url() === `${origin}/api/onboarding/welcome-chat` &&
        r.request().method() === 'POST' &&
        r.ok()
    ),
    page.getByTestId('onboarding-live-done').click(),
  ]);
  const welcome = await response.json();
  expect(welcome.success).toBe(true);
  const id = z.uuid().parse(welcome.conversationId);
  expect(id).not.toBe(conversationId);
  expect(welcome.route).toBe(welcomeRoute(id));
  const threads = await sql`
    SELECT user_id = ${appUserId} AS "sameUser",
      creator_profile_id = ${profileId} AS "sameProfile",
      session_id IS NULL AS "noSession"
    FROM chat_conversations WHERE id = ${id}
  `;
  expect(threads).toEqual([
    { sameUser: true, sameProfile: true, noSession: true },
  ]);
  await page.waitForURL(url => isOwnedWelcomeChatLocation(url, origin, id));
}

export async function proveAnonymousTranscriptReadback(
  sql: ReturnType<typeof neon<false, false>>,
  clientMessageId: string
): Promise<string> {
  return certStep(
    'onboarding',
    'onboarding-anonymous-transcript-readback',
    async () => {
      const persistedMessages = await sql`
        SELECT conversation_id
        FROM chat_messages
        WHERE client_message_id = ${clientMessageId}
          AND role = 'user'
        ORDER BY created_at DESC
        LIMIT 2
      `;
      expect(
        persistedMessages.length,
        'Anonymous chat user message was not persisted exactly once'
      ).toBe(1);
      const conversationId = persistedMessages[0]?.conversation_id;
      if (typeof conversationId !== 'string' || !conversationId) {
        throw new Error('Anonymous chat did not reserve a conversation');
      }
      return conversationId;
    }
  );
}

/** Complete fixture cleanup before recording the exact profile reset readback. */
export async function proveClaimReset(
  databaseUrl: string,
  emails: readonly string[],
  cleanup: () => Promise<void>
) {
  if (emails.length === 0) {
    certStepBlocked(
      'claim',
      'claim-journey-reset-readback',
      'The journey stopped before it reached a claim fixture identity.',
      'evidence'
    );
    return;
  }

  await certStep('claim', 'claim-journey-reset-readback', async () => {
    await cleanup();
    const sql = neon(databaseUrl);
    const [remaining] = await sql`
      SELECT count(*)::int AS count FROM creator_profiles cp
      JOIN users u ON u.id=cp.user_id WHERE u.email=ANY(${emails})
        AND (cp.is_public=true OR cp.spotify_id IS NOT NULL OR cp.spotify_url IS NOT NULL)
    `;
    expect(remaining?.count).toBe(0);
  });
}

/** Nine previously missing cases, on the same real claim and imported catalog. */
export async function proveClaimFreeAndOfferCone(context: ConeContext) {
  const {
    page,
    databaseUrl,
    appUserId,
    betterAuthUserId,
    profileId,
    claimId,
    conversationId,
    handle,
    spotifyArtistId,
    artistName,
    previewText,
    importedReleaseTitle,
    onboardingCookies,
  } = context;
  const sql = neon(databaseUrl);
  const origin = new URL(page.url()).origin;
  if (
    process.env.EXPECTED_VERCEL_ENVIRONMENT !== 'preview' ||
    origin !== process.env.EXPECTED_VERCEL_DEPLOYMENT_ORIGIN
  ) {
    throw new Error(
      'Interactive cone proof requires its pinned isolated Preview'
    );
  }
  const readOwnership = async () => {
    const [proof] = await sql`
      SELECT cp.id, cp.user_id AS "userId", cp.spotify_id AS "spotifyId",
        cp.display_name AS "displayName", cp.username_normalized AS handle,
        cp.is_claimed AS "isClaimed", cp.is_public AS "isPublic",
        u.active_profile_id AS "activeProfileId", c.user_id AS "conversationUserId",
        c.creator_profile_id AS "conversationProfileId",
        (SELECT count(*)::int FROM creator_profiles p WHERE p.spotify_id=${spotifyArtistId}) AS "artistProfileCount",
        (SELECT count(*)::int FROM user_profile_claims o WHERE o.creator_profile_id=cp.id AND o.role='owner') AS "ownerCount",
        (SELECT id FROM user_profile_claims o WHERE o.creator_profile_id=cp.id AND o.user_id=u.id AND o.role='owner' LIMIT 1) AS "claimId"
      FROM creator_profiles cp JOIN users u ON u.id=cp.user_id
      JOIN chat_conversations c ON c.id=${conversationId}
      WHERE cp.id=${profileId} AND u.better_auth_user_id=${betterAuthUserId}
    `;
    return proof;
  };
  const owned = {
    id: profileId,
    userId: appUserId,
    spotifyId: spotifyArtistId,
    displayName: artistName,
    handle,
    isClaimed: true,
    isPublic: true,
    activeProfileId: profileId,
    conversationUserId: appUserId,
    conversationProfileId: profileId,
    artistProfileCount: 1,
    ownerCount: 1,
    claimId,
  };
  const readCatalog = () => sql`
    SELECT r.id, r.title, r.slug, pl.url AS "spotifyUrl"
    FROM discog_releases r JOIN provider_links pl ON pl.release_id=r.id AND pl.provider_id='spotify'
    WHERE r.creator_profile_id=${profileId} AND r.source_type='ingested' AND r.deleted_at IS NULL
    ORDER BY r.id, pl.id
  `;
  await certStep('claim', 'cone-claim-intent-survives-auth', async () => {
    expect(previewText).toContain(artistName);
    expect(await readOwnership()).toMatchObject(owned);
  });
  const catalog = await certStep(
    'claim',
    'cone-claim-imported-state-preserved',
    async () => {
      // The claim schedules Spotify import in the background. Its completion
      // event is written after the last release, so a partial catalog never
      // becomes the baseline for the persistence checks below.
      await expect
        .poll(
          async () => {
            const [receipt] = await sql`
              SELECT EXISTS (
                SELECT 1 FROM server_analytics_events
                WHERE source_entity_type = 'creator_profile'
                  AND source_entity_id = ${profileId}
                  AND event_name = 'releases_synced'
                  AND properties->>'source' = 'spotify_onboarding_chat'
                  AND properties->'isInitialConnect' = 'true'::jsonb
              ) AS completed
            `;
            return receipt?.completed;
          },
          {
            message:
              'Spotify onboarding import did not finish for the claimed profile',
            timeout: 180_000,
            intervals: [2_000, 5_000, 10_000],
          }
        )
        .toBe(true);
      const importedCatalog = await readCatalog();
      // This title was visible in the anonymous preview before OTP. The app
      // imported it during onboarding without any manual entry.
      expect(previewText).toContain(importedReleaseTitle);
      expect(importedCatalog.length).toBeGreaterThan(0);
      expect(
        importedCatalog.some(row => row.title === importedReleaseTitle)
      ).toBe(true);
      expect(
        importedCatalog.every(row =>
          /^https:\/\/open\.spotify\.com\/album\//.test(String(row.spotifyUrl))
        )
      ).toBe(true);
      return importedCatalog;
    }
  );
  const offerUrl = new URL(APP_ROUTES.ONBOARDING_CHECKOUT, origin).href;
  const readOffer = () => sql`
    SELECT event_name AS name FROM server_analytics_events
    WHERE source_entity_type='creator_profile' AND source_entity_id=${profileId}
      AND event_name IN ('onboarding_upgrade_offer_seen','onboarding_upgrade_offer_dismissed','onboarding_upgrade_offer_accepted')
    ORDER BY created_at
  `;
  await certStep('checkout', 'cone-offer-context-skippable', async () => {
    // The claim handoff opens the organic offer. Its first render records
    // the impression, so exercise that screen before leaving it.
    await page.waitForURL(offerUrl, { timeout: 60_000 });
    await expect
      .poll(readOffer, { timeout: 15_000 })
      .toEqual([{ name: 'onboarding_upgrade_offer_seen' }]);
    await expect(page.getByTestId('onboarding-checkout-skip')).toBeVisible();
    await captureBranch(page, 'first-offer');
    await page.reload();
    await expect(page).toHaveURL(offerUrl);
    await expect(page.getByTestId('onboarding-checkout-start')).toBeEnabled();
    await expect(
      page.getByText(artistName, { exact: true }).first()
    ).toBeVisible();
    await expect(page.getByTestId('upgrade-profile-preview')).toContainText(
      importedReleaseTitle
    );
    await expect(page.getByTestId('onboarding-checkout-skip')).toHaveText(
      'Not Now'
    );
    await certStep('onboarding', 'cone-free-ownership-understood', async () => {
      await expect(
        page.getByText(requireClaim('price.free'), {
          exact: true,
        })
      ).toBeVisible();
      await expect(
        page.getByText(artistName, { exact: true }).first()
      ).toBeVisible();
      await expect(page.getByTestId('upgrade-profile-preview')).toContainText(
        importedReleaseTitle
      );
      expect(await readOwnership()).toMatchObject(owned);
    });
    await page.getByTestId('onboarding-checkout-skip').click();
    // Step 4 (JOV-17962): their page, then Done opens the welcome chat.
    await expect(page).toHaveURL(`${origin}${DEFAULT_ONBOARDING_RETURN_TO}`);
    // The operator approved this artist before the offer tab was resumed.
    const finishedPage = page.getByTestId('onboarding-live-step');
    await expect(finishedPage).toHaveAttribute('data-live-state', 'live');
    await expect(
      finishedPage.getByRole('heading', {
        name: 'Your page is live',
        exact: true,
      })
    ).toBeVisible();
    await expect(page.getByTestId('onboarding-live-page')).toContainText(
      artistName
    );
    await captureBranch(page, 'page-live');
    await proveWelcomeChat(sql, origin, context);
    expect(await readOwnership()).toMatchObject(owned);
  });
  await certStep(
    'claim',
    'cone-claim-refresh-back-retry-recoverable',
    async () => {
      await page.goto(`${origin}${APP_ROUTES.RELEASES}`);
      await expect(
        page.getByText(importedReleaseTitle, { exact: true }).first()
      ).toBeVisible();
      await page.reload();
      await expect(
        page.getByText(importedReleaseTitle, { exact: true }).first()
      ).toBeVisible();
      await page.goto(`${origin}${APP_ROUTES.TASKS}`);
      await page.goBack();
      await expect(
        page.getByText(importedReleaseTitle, { exact: true }).first()
      ).toBeVisible();
      expect(await readOwnership()).toMatchObject(owned);
      expect(await readCatalog()).toEqual(catalog);
    }
  );
  await certStep(
    'claim',
    'cone-claim-duplicate-ownership-prevented',
    async () => {
      expect(
        onboardingCookies.length,
        'Original signed onboarding cookie is required for a genuine claim retry'
      ).toBeGreaterThan(0);
      // Restore the SAME signed run-owned anonymous cookie, like a lost claim
      // response. Two actual retries must not fork profiles or owner grants.
      await page.context().addCookies(onboardingCookies);
      const responses = await Promise.all([
        page.request.post(`${origin}/api/onboarding/claim`, { data: {} }),
        page.request.post(`${origin}/api/onboarding/claim`, { data: {} }),
      ]);
      for (const response of responses) {
        expect(response.status()).toBe(200);
        expect(await response.json()).toMatchObject({ claimed: 0 });
      }
      expect(await readOwnership()).toMatchObject(owned);
      expect(await readCatalog()).toEqual(catalog);
    }
  );
  await certStep(
    'onboarding',
    'cone-free-no-reentry-imported-info',
    async () => {
      await page.goto(`${origin}${APP_ROUTES.RELEASES}`);
      assertImportedReleasesLocation(page.url(), origin);
      await expect(
        page.getByText(importedReleaseTitle, { exact: true }).first()
      ).toBeVisible();
      expect(await getBillingStatus(page)).toMatchObject({
        isPro: false,
        plan: 'free',
      });
      await captureBranch(page, 'free-library');
      expect(await readOwnership()).toMatchObject(owned);
    }
  );
  await certStep(
    'checkout',
    'cone-offer-free-state-not-falsely-degraded',
    async () => {
      expect(await getBillingStatus(page)).toMatchObject({
        isPro: false,
        plan: 'free',
      });
      expect(await readOwnership()).toMatchObject(owned);
      expect(await readCatalog()).toEqual(catalog);
      await page.goto(`${origin}${APP_ROUTES.RELEASES}`);
      await expect(
        page.getByText(importedReleaseTitle, { exact: true }).first()
      ).toBeVisible();
    }
  );
  await certStep('checkout', 'cone-offer-one-time-state-correct', async () => {
    await expect
      .poll(readOffer, { timeout: 15_000 })
      .toEqual([
        { name: 'onboarding_upgrade_offer_seen' },
        { name: 'onboarding_upgrade_offer_dismissed' },
      ]);
    await page.goto(offerUrl);
    await expect(page).toHaveURL(`${origin}${DEFAULT_ONBOARDING_RETURN_TO}`);
    expect(await readOwnership()).toMatchObject(owned);
    await expect(page.getByTestId('onboarding-checkout-skip')).toHaveCount(0);
    await page.reload();
    expect(await readOffer()).toEqual([
      { name: 'onboarding_upgrade_offer_seen' },
      { name: 'onboarding_upgrade_offer_dismissed' },
    ]);
    // The once-only suppression must not stop an artist's explicit upgrade.
    await page.goto(`${origin}/onboarding/checkout?plan=pro&source=intent`);
    await expect(page.getByTestId('onboarding-checkout-skip')).toBeVisible();
    await captureBranch(page, 'explicit-upgrade');
  });
}

/** Add the operator audit only after the pending artist checks. */
export async function recordOperatorApproval(
  sql: ReturnType<typeof neon<false, false>>,
  betterAuthUserId: string,
  email: string
) {
  const id = z.uuid();
  const [user] = await sql`
    SELECT id, waitlist_entry_id AS "waitlistEntryId"
    FROM users
    WHERE better_auth_user_id = ${betterAuthUserId} AND is_admin IS FALSE AND email = ${email}
  `;
  expect(user, 'Golden Path user must exist before approval').toBeTruthy();
  const normalized = email.trim().toLowerCase();
  const userId = id.parse(user?.id);
  let entryId = id.nullable().parse(user?.waitlistEntryId);
  if (!entryId) {
    const [existing] = await sql`
      SELECT id FROM waitlist_entries
      WHERE email_normalized = ${normalized} AND canonical = true
      LIMIT 1
    `;
    entryId = existing ? id.parse(existing.id) : null;
  }
  if (entryId) {
    await sql`
      UPDATE waitlist_entries
      SET status = 'approved', approved_at = now(), updated_at = now()
      WHERE id = ${entryId}
    `;
  } else {
    const [created] = await sql`
      INSERT INTO waitlist_entries (email, email_normalized, status, source, approved_at)
      VALUES (${email}, ${normalized}, 'approved', 'golden_path_operator_approval', now())
      RETURNING id
    `;
    entryId = id.parse(created?.id);
  }
  await sql`
    INSERT INTO waitlist_audit_logs (waitlist_entry_id, actor_type, to_status, reason)
    VALUES (${entryId}, 'admin', 'approved', 'golden-path operator approval fixture')
  `;
  await sql`UPDATE users SET waitlist_entry_id = ${entryId} WHERE id = ${userId}`;
}

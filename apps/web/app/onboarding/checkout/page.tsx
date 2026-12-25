import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getDashboardData } from '@/app/app/(shell)/dashboard/actions';
import { APP_ROUTES } from '@/constants/routes';

import {
  CanonicalUserState,
  getRedirectForState,
  resolveUserState,
} from '@/lib/auth/gate';
import type { PlanIntentTier } from '@/lib/auth/plan-intent';
import {
  DEFAULT_UPSELL_PLAN,
  getPlanIntentFromCookies,
  isPaidIntent,
  recommendPlan,
  validatePlan,
} from '@/lib/auth/plan-intent';
import { isSelfServiceOffer } from '@/lib/billing/offer-truth';
import { DEMO_UPGRADE_PREVIEW } from '@/lib/billing/upgrade-preview';
import { loadUpgradePreview } from '@/lib/billing/upgrade-preview.server';
import { claimStateHref } from '@/lib/claim/artist-offer-claim';
import { readCheckoutClaimState } from '@/lib/claim/checkout-claim-state.server';
import {
  readClaimVerification,
  requiresClaimVerification,
} from '@/lib/claim/claim-verification';
import { PRICING } from '@/lib/config/pricing';
import { isVisualCaptureSyntheticAuthEnabled } from '@/lib/e2e/runtime';
import {
  type OnboardingCatalogPreview,
  toPreviewPublicReleases,
} from '@/lib/onboarding/catalog-preview';
import { resolveOnboardingCheckoutCatalog } from '@/lib/onboarding/catalog-preview.server';
import { normalizeOnboardingReturnTo } from '@/lib/onboarding/return-to';
import {
  hasOnboardingUpgradeOfferState,
  isAlreadyOnUpgradePlan,
  recordOnboardingCheckoutShown,
  recordOnboardingUpgradeOfferEvent,
} from '@/lib/onboarding/upgrade-offer';
import { isRenderFixtureEnabled } from '@/lib/render-fixture-policy';
import { OnboardingCheckoutClient } from './OnboardingCheckoutClient';

/**
 * Map a plan tier to its Stripe price IDs for checkout.
 * Returns monthly and optional annual price IDs.
 */
function resolvePriceIds(plan: PlanIntentTier): {
  monthlyPriceId: string;
  annualPriceId: string | null;
  monthlyAmount: number;
  annualAmount: number | null;
} {
  switch (plan) {
    case 'pro':
      return {
        monthlyPriceId: PRICING.pro.monthly.priceId || '',
        annualPriceId: null,
        monthlyAmount: PRICING.pro.monthly.amount,
        annualAmount: null,
      };
    default:
      return {
        monthlyPriceId: '',
        annualPriceId: null,
        monthlyAmount: 0,
        annualAmount: null,
      };
  }
}

function readStoredCatalogPreview(
  settings: unknown
): OnboardingCatalogPreview | null {
  if (!settings || typeof settings !== 'object') return null;
  const onboarding = (settings as Record<string, unknown>).onboarding;
  if (!onboarding || typeof onboarding !== 'object') return null;
  const preview = (onboarding as Record<string, unknown>).catalogPreview;
  if (!preview || typeof preview !== 'object') return null;
  const candidate = preview as { total?: unknown; releases?: unknown };
  if (
    typeof candidate.total !== 'number' ||
    !Array.isArray(candidate.releases)
  ) {
    return null;
  }
  return preview as OnboardingCatalogPreview;
}

export const dynamic = 'force-dynamic';

export default async function OnboardingCheckoutPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  // JOV-8068 screen-audit producer. The authenticated screenshot proof
  // enters through /api/dev/test-auth/enter, then this branch renders the
  // registered checkout screen without the noop database. Signed-out
  // requests never reach it: the proxy redirects them to /signin.
  // VERCEL_ENV=production fails closed and keeps the auth gate.
  // Golden Path also sets PUBLIC_NOAUTH_SMOKE, but needs the real claim state.
  if (isRenderFixtureEnabled() && isVisualCaptureSyntheticAuthEnabled()) {
    const pricing = resolvePriceIds('pro');
    return (
      <OnboardingCheckoutClient
        plan='pro'
        profileId='11111111-1111-4111-8111-111111111111'
        monthlyPriceId={pricing.monthlyPriceId || 'price_screen_cert_pro_month'}
        annualPriceId={null}
        monthlyAmount={pricing.monthlyAmount}
        annualAmount={null}
        spotifyFollowers={1200}
        isDefaultUpsell
        profileLive
        preview={DEMO_UPGRADE_PREVIEW}
      />
    );
  }

  // Verify authentication
  const authResult = await resolveUserState();
  if (
    !authResult.clerkUserId ||
    authResult.state === CanonicalUserState.UNAUTHENTICATED
  ) {
    redirect(APP_ROUTES.SIGNIN);
  }

  // Read plan intent from cookie, falling back to ?plan= query param
  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map(c => `${c.name}=${c.value}`)
    .join('; ');
  let planIntent: PlanIntentTier | null =
    getPlanIntentFromCookies(cookieHeader);

  const params = await searchParams;
  if (!planIntent) {
    const planParam = typeof params.plan === 'string' ? params.plan : null;
    planIntent = validatePlan(planParam);
  }

  // Determine if this is an organic upsell vs explicit paid intent
  // source= query param is authoritative (set by navigateAfterOnboarding)
  const sourceParam = typeof params.source === 'string' ? params.source : null;
  const isDefaultUpsell = sourceParam !== 'intent';

  // If no paid intent, temporarily default to pro (may be overridden by recommendPlan below)
  if (!planIntent || !isPaidIntent(planIntent)) {
    planIntent = DEFAULT_UPSELL_PLAN;
  }

  const interval =
    params.interval ??
    cookieStore.get('jovie_billing_interval')?.value ??
    'month';
  if (
    typeof interval !== 'string' ||
    !isSelfServiceOffer(planIntent, interval)
  ) {
    redirect(APP_ROUTES.PRICING);
  }

  // Get profile data for the value preview
  let profileData: {
    id: string | null;
    displayName: string;
    username: string;
    avatarUrl: string | null;
    bio: string | null;
    isVerified: boolean;
    spotifyFollowers: number | null;
    spotifyId: string | null;
  } = {
    id: null,
    displayName: '',
    username: '',
    avatarUrl: null,
    bio: null,
    isVerified: false,
    spotifyFollowers: null,
    spotifyId: null,
  };

  // JOV-8068: a truthful "your profile is live" upsell requires a claimed,
  // completed, public profile — not just any row selected by the dashboard.
  let profileLive = false;
  let storedCatalog: OnboardingCatalogPreview | null = null;
  let heldLowReachSpotifyId: string | null = null;

  try {
    const dashboardData = await getDashboardData();
    const profile = dashboardData.selectedProfile;
    if (profile) {
      const settings = (profile as Record<string, unknown>).settings;
      storedCatalog = readStoredCatalogPreview(settings);
      const heldVerification = readClaimVerification(settings);
      if (
        heldVerification &&
        !requiresClaimVerification(heldVerification.reach.value)
      ) {
        heldLowReachSpotifyId = heldVerification.spotifyArtistId;
      }
      profileData = {
        id: profile.id ?? null,
        displayName: profile.displayName || '',
        username: profile.username || '',
        avatarUrl: profile.avatarUrl || null,
        bio: profile.bio ?? null,
        isVerified: profile.isVerified === true,
        spotifyFollowers:
          ((profile as Record<string, unknown>).spotifyFollowers as
            | number
            | null) ?? null,
        spotifyId: profile.spotifyId ?? null,
      };
      profileLive = Boolean(
        profile.isPublic && profile.isClaimed && profile.onboardingCompletedAt
      );
    }
  } catch {
    // Profile load failed — proceed with empty data
  }

  // Paying never publishes a page; proof does. A free-admission page that is
  // waiting for proof may still check out, and says so plainly.
  // The checkout API applies the same rule to every purchase.
  const claimState = authResult.dbUserId
    ? await readCheckoutClaimState(authResult.dbUserId)
    : 'clear';
  if (claimState === 'turned_down') redirect(claimStateHref('turned_down'));
  const proofPending = claimState === 'proof_pending';

  // Smart plan recommendation only for organic users with no expressed paid intent.
  // If the user has a paid-intent cookie (e.g., founding), preserve it — don't override
  // with recommendPlan. Also fall back to pro if Max plan is disabled.
  const hadPaidIntentFromCookie = isPaidIntent(
    getPlanIntentFromCookies(cookieHeader)
  );
  if (isDefaultUpsell && !hadPaidIntentFromCookie) {
    let recommended = recommendPlan(profileData.spotifyFollowers);
    if (!isSelfServiceOffer(recommended)) {
      recommended = DEFAULT_UPSELL_PLAN;
    }
    planIntent = recommended;
  }

  const returnTo = normalizeOnboardingReturnTo(
    typeof params.returnTo === 'string' ? params.returnTo : null
  );

  // Already paying: say so instead of selling the plan again, and record no
  // offer impression.
  if (await isAlreadyOnUpgradePlan()) {
    const catalog = await resolveOnboardingCheckoutCatalog({
      storedCatalog,
      spotifyArtistId: profileData.spotifyId ?? heldLowReachSpotifyId,
    });
    return (
      <OnboardingCheckoutClient
        plan={planIntent}
        profileId={profileData.id}
        monthlyPriceId=''
        annualPriceId={null}
        monthlyAmount={0}
        annualAmount={null}
        spotifyFollowers={profileData.spotifyFollowers}
        isDefaultUpsell={isDefaultUpsell}
        profileLive={profileLive}
        proofPending={proofPending}
        alreadyOnPlan
        preview={
          await loadUpgradePreview(
            profileData,
            toPreviewPublicReleases(catalog, profileData.displayName)
          )
        }
      />
    );
  }

  // JOV-8068: the organic upsell may only render once the claimed profile is
  // actually live. A signed-in visitor mid-interview (or a bare claim) is
  // routed by canonical state — /start to finish onboarding, /app when
  // already active — never a premature offer over an empty preview.
  // Explicit paid intent (source=intent) is unaffected — it is
  // artist-initiated checkout, not an offer impression.
  if (isDefaultUpsell && !profileLive && !proofPending) {
    redirect(getRedirectForState(authResult.state) ?? APP_ROUTES.START);
  }

  // JOV-6675: the Artist Presence upgrade offer surfaces at most once per
  // claimed artist. Any prior seen/accepted/dismissed receipt means the offer
  // was already presented — skip straight to the post-onboarding destination
  // instead of nagging. Only the organic upsell is gated; an explicit
  // paid-intent visit (source=intent) is artist-initiated checkout, not an
  // offer impression.
  if (isDefaultUpsell && profileData.id) {
    const alreadyOffered = await hasOnboardingUpgradeOfferState(profileData.id);
    if (alreadyOffered) {
      redirect(returnTo);
    }
  }

  // Resolve Stripe price IDs server-side (secure — never exposed as raw env vars)
  const pricing = resolvePriceIds(planIntent);

  if (!pricing.monthlyPriceId) {
    // Price not configured — skip checkout. Incomplete profiles must return
    // to onboarding, not /app (the shell immediately redirects them back to
    // /start and can loop with /onboarding/checkout — JOV-2454 / ENG-002).
    const stateRedirect = getRedirectForState(authResult.state);
    redirect(stateRedirect ?? APP_ROUTES.DASHBOARD);
  }

  // Durable server-side "offer seen" receipt, recorded only when the offer
  // will actually render, so the once-per-artist gate above is reliable.
  if (isDefaultUpsell && profileData.id) {
    await recordOnboardingUpgradeOfferEvent(profileData.id, 'seen', planIntent);
  }

  // Durable checkout_shown for company-state; sink failure never blocks checkout.
  if (profileData.id) {
    await recordOnboardingCheckoutShown({
      profileId: profileData.id,
      plan: planIntent,
      source: isDefaultUpsell ? 'upsell_intercept' : 'paid_intent',
    }).catch(() => undefined);
  }

  // JOV-17982: below the price, the artist's own page with its real releases
  // (JOV-9758: the stored catalog preview stands in until the import lands).
  const catalog = await resolveOnboardingCheckoutCatalog({
    storedCatalog,
    spotifyArtistId: profileData.spotifyId ?? heldLowReachSpotifyId,
  });
  const preview = await loadUpgradePreview(
    profileData,
    toPreviewPublicReleases(catalog, profileData.displayName)
  );

  return (
    <OnboardingCheckoutClient
      plan={planIntent}
      profileId={profileData.id}
      monthlyPriceId={pricing.monthlyPriceId}
      annualPriceId={pricing.annualPriceId}
      monthlyAmount={pricing.monthlyAmount}
      annualAmount={pricing.annualAmount}
      spotifyFollowers={profileData.spotifyFollowers}
      isDefaultUpsell={isDefaultUpsell}
      profileLive={profileLive}
      proofPending={proofPending}
      preview={preview}
    />
  );
}

import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { OnboardingSessionBoundary } from '@/components/features/onboarding/OnboardingSessionBoundary';
import { getStartRouteRedirect } from '@/lib/auth/access-route-redirect';
import { CanonicalUserState } from '@/lib/auth/canonical-user-state';
import { resolveUserState } from '@/lib/auth/gate';
import { getRequestSession } from '@/lib/auth/request-session';
import { env } from '@/lib/env-server';
import { captureWarning } from '@/lib/error-tracking';
import { resolveReleasePromotionEntry } from '@/lib/onboarding/release-promotion-entry.server';
import { getCurrentOnboardingSessionId } from '@/lib/onboarding/session';
import { resolveStartEntryHandoff } from '@/lib/onboarding/start-entry-handoff';
import { resolveStartEntryProfile } from '@/lib/onboarding/start-entry-profile.server';
import { documentTitle } from '@/lib/seo/document-title';
import { resolveSyntheticPassage } from '@/lib/synthetic/passage.server';
import { resolveSyntheticPassageToken } from '@/lib/synthetic/passage-token.server';
import {
  isPublicSignupClosed,
  PUBLIC_SIGNUP_CLOSED_REDIRECT,
} from '@/lib/waitlist/public-signup-gate';
import {
  recordWinbackResumeClick,
  resolveWinbackResumeToken,
} from '@/lib/waitlist/winback-resume.server';

/**
 * Canonical onboarding chat entry point.
 *
 * The page is intentionally read-only. `/api/chat` mints the signed
 * `jovie_onboarding_session` cookie on the visitor's first onboarding
 * message, because cookies can only be modified from a route handler or
 * server action.
 *
 * Placed under `app/(dynamic)/` so the marketing-static rule does not apply
 * — this route streams guided replies and cards through `/api/chat`. CSP
 * nonce and middleware behavior follow the existing dynamic-group conventions.
 *
 * The visual shell here is intentionally minimal for v1. Cinematic reveal
 * choreography (per the JOV-2132 plan + Stanley refs) lands incrementally
 * after the first round of real-artist watch sessions.
 */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: documentTitle('Start with Jovie'),
  // JOV-7794: no unmeasured speed claim, no single-ICP wording.
  description: 'Claim your name and start your Jovie profile.',
  robots: { index: false, follow: false },
};

/**
 * Approved synthetic principals (JOV-7697) get Cloudflare's test sitekey so
 * the widget mints the dummy token that `/api/chat` verifies in test mode.
 * The server decides passage again on every chat request; this only picks
 * which widget renders. Anonymous visitors never trigger a session read;
 * only a request carrying a canary passage token is checked further.
 */
async function resolveSyntheticTurnstileTestMode(
  isSignedIn: boolean
): Promise<boolean> {
  try {
    if (!isSignedIn) {
      const requestHeaders = await headers();
      // Production certification canary token (JOV-9625). Verify-only here;
      // /api/chat consumes it before accepting a test-mode token.
      return (
        (await resolveSyntheticPassageToken(requestHeaders, 'onboarding_chat', {
          consume: false,
        })) !== null
      );
    }
    // Same cookie-mode read the auth gate already made for this request, so
    // this reuses its result instead of asking Better Auth a second time.
    const session = await getRequestSession('cookie');
    return (await resolveSyntheticPassage(session, 'onboarding_chat')) !== null;
  } catch (error) {
    await captureWarning(
      '[start] synthetic passage check failed; using the production sitekey',
      error,
      { operation: 'resolveSyntheticTurnstileTestMode' }
    );
    return false;
  }
}

export default async function StartPage(
  {
    searchParams,
  }: Readonly<{
    searchParams: Promise<Record<string, string | string[] | undefined>>;
  }> = { searchParams: Promise.resolve({}) }
) {
  const params = await searchParams;
  // The protected Work route preserves this destination through sign-in and
  // applies the ordinary account and profile checks.
  const releasePromotionEntry = resolveReleasePromotionEntry(params);
  if (releasePromotionEntry) {
    redirect(releasePromotionEntry);
  }

  const intentId =
    typeof params.intent_id === 'string' ? params.intent_id : undefined;
  const starterHandoff = resolveStartEntryHandoff(params);

  // Win-back resume link (founder dispatch 2026-11-09):
  // /start?resume=winback&w=<signed token> lands in setup even while public
  // signup is closed — the token is a high-entropy value minted with the
  // held win-back draft and verified against the operating ledger here.
  // Best-effort: a failed lookup never blocks the page, it only keeps the
  // closed-signup redirect in force.
  const winbackResume =
    params.resume === 'winback' && typeof params.w === 'string'
      ? await resolveWinbackResumeToken(params.w)
      : null;
  if (winbackResume) {
    await recordWinbackResumeClick(winbackResume);
  }

  // JOV-7753: a handle-only entry (outreach, claim redirect) shows the
  // visitor's real page first. Explicit prompts and intents keep their flow.
  // A taken handle is the exception: it must say so even when a starter prompt
  // rides along (JOV-9624), otherwise the visitor chats toward a name that is
  // not theirs to claim.
  const [authResult, resolvedEntryProfile] = await Promise.all([
    resolveUserState({ createDbUserIfMissing: false }),
    intentId ? Promise.resolve(null) : resolveStartEntryProfile(params),
  ]);
  const entryProfile =
    starterHandoff && resolvedEntryProfile?.status !== 'claimed'
      ? null
      : resolvedEntryProfile;
  const startRedirect = getStartRouteRedirect(authResult.state);
  if (startRedirect) {
    redirect(startRedirect);
  }

  const isSignedIn = authResult.state !== CanonicalUserState.UNAUTHENTICATED;
  const requiresTurnstile = env.ONBOARDING_SYSTEM1_ENGINE === 'off';
  const syntheticPassage =
    (!isSignedIn || requiresTurnstile) &&
    (await resolveSyntheticTurnstileTestMode(isSignedIn));
  // Closed public signup (canon/PRODUCT.md, 2026-11-02): anonymous visitors
  // join the waitlist. Signed-in users (including redeemed invitees) keep the
  // golden path, and the production certification canary (verified passage
  // token) still exercises anonymous /start.
  if (
    !isSignedIn &&
    !syntheticPassage &&
    !winbackResume &&
    isPublicSignupClosed()
  ) {
    redirect(PUBLIC_SIGNUP_CLOSED_REDIRECT);
  }
  // No account and no onboarding cookie: there is nothing to restore, so the
  // client does not need to fetch an empty snapshot before showing the chat.
  const freshAnonymous =
    !isSignedIn && (await getCurrentOnboardingSessionId()) === null;

  return (
    <OnboardingSessionBoundary
      isSignedIn={isSignedIn}
      savedWaitlistRequestIdentityId={
        authResult.state === CanonicalUserState.WAITLIST_PENDING
          ? (authResult.clerkUserId ?? null)
          : null
      }
      requiresTurnstile={requiresTurnstile}
      turnstileTestMode={syntheticPassage}
      intentId={intentId}
      sessionLabel='pending'
      starterHandoff={starterHandoff}
      entryProfile={entryProfile}
      initialSnapshot={
        freshAnonymous
          ? {
              identityId: null,
              conversationId: null,
              owned: false,
              messages: [],
            }
          : undefined
      }
    />
  );
}

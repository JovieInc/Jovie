import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { WaitlistPublicLanding } from '@/components/features/waitlist/WaitlistPublicLanding';
import { WaitlistSuccessView } from '@/components/features/waitlist/WaitlistSuccessView';
import { MarketingPageContractMarkers } from '@/components/site/MarketingPageContractMarkers';
import { APP_ROUTES } from '@/constants/routes';
import { getWaitlistRouteRedirect } from '@/lib/auth/access-route-redirect';
import {
  CanonicalUserState,
  getWaitlistAccess,
  getWaitlistReservedHandle,
  resolveUserState,
} from '@/lib/auth/gate';
import { getPublicPriceClaim } from '@/lib/billing/offer-truth';
import { db } from '@/lib/db';
import { captureError } from '@/lib/error-tracking';
import {
  accountStillNeedsSetup,
  readAccountEntryId,
  readReturnOptions,
} from '@/lib/waitlist/held-admission';
import { isPublicSignupClosed } from '@/lib/waitlist/public-signup-gate';
import { isWaitlistGateEnabled } from '@/lib/waitlist/settings';
import { isWaitlistPendingStatus } from '@/lib/waitlist/state-machine';

function WaitlistRouteWithContract({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return (
    <>
      <MarketingPageContractMarkers />

      {children}
    </>
  );
}

function renderPublicWaitlistEntry() {
  if (!isPublicSignupClosed()) {
    redirect(getPublicPriceClaim('pro').ctaHref);
  }
  return (
    <WaitlistRouteWithContract>
      <main>
        <WaitlistPublicLanding signupClosed />
      </main>
    </WaitlistRouteWithContract>
  );
}

/** The receipt must still render when the hold can't be read. */
async function readReturnOptionsSafely(
  entryId: string
): ReturnType<typeof readReturnOptions> {
  try {
    return await readReturnOptions(db, entryId);
  } catch (error) {
    await captureError('Waitlist hold unreadable on return', error, {
      route: '/waitlist',
    });
    return { hold: null, recheckAdmission: false, placesOpenAt: null };
  }
}

/**
 * /waitlist serves the public entry or a pending account's receipt.
 * Pre-receipt accounts can resume /start.
 */
export default async function WaitlistPage() {
  // Public route health exercises the anonymous path without a database.
  if (process.env.PUBLIC_NOAUTH_SMOKE === '1') {
    return renderPublicWaitlistEntry();
  }

  const authResult = await resolveUserState({ createDbUserIfMissing: false });
  if (authResult.state === CanonicalUserState.UNAUTHENTICATED) {
    return renderPublicWaitlistEntry();
  }

  const waitlistRedirect = getWaitlistRouteRedirect(authResult.state);
  if (waitlistRedirect) {
    redirect(waitlistRedirect);
  }

  // Signed in before naming an artist: there is no request to hold yet, so
  // finish setup. An unreadable entry keeps the receipt, which can't loop.
  if (
    authResult.state === CanonicalUserState.WAITLIST_PENDING &&
    authResult.dbUserId &&
    (await accountStillNeedsSetup(authResult.dbUserId).catch(() => false))
  ) {
    redirect(APP_ROUTES.START);
  }

  // JOV-6449: gate-off post-auth must not depend on a waitlist table read.
  // Canonical WAITLIST_PENDING is enough to render the receipt.
  const waitlistGateEnabled = await isWaitlistGateEnabled();
  if (
    authResult.state === CanonicalUserState.WAITLIST_PENDING &&
    !waitlistGateEnabled
  ) {
    const entryId = authResult.dbUserId
      ? await readAccountEntryId(authResult.dbUserId).catch(() => null)
      : null;
    return renderHeldStep(authResult.context.email, entryId);
  }

  const access = authResult.context.email
    ? await getWaitlistAccess(authResult.context.email)
    : null;
  if (access?.entryId && isWaitlistPendingStatus(access.status)) {
    return renderHeldStep(authResult.context.email, access.entryId);
  }

  // A stale pending status must not claim success or bounce a signed-in user
  // through /signup -> /waitlist indefinitely.
  return (
    <WaitlistRouteWithContract>
      <WaitlistSuccessView
        outcome='receipt_unavailable'
        email={authResult.context.email}
      />
    </WaitlistRouteWithContract>
  );
}

async function renderHeldStep(
  email: string | null | undefined,
  entryId: string | null
) {
  const [reservedHandle, options] = await Promise.all([
    entryId ? getWaitlistReservedHandle(entryId).catch(() => null) : null,
    entryId ? readReturnOptionsSafely(entryId) : null,
  ]);
  return (
    <WaitlistRouteWithContract>
      <WaitlistSuccessView
        email={email}
        reservedHandle={reservedHandle}
        placesOpenAt={options?.placesOpenAt}
        recheckAdmission={options?.recheckAdmission}
      />
    </WaitlistRouteWithContract>
  );
}

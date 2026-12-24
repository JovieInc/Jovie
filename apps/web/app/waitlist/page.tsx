import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { WaitlistPublicLanding } from '@/components/features/waitlist/WaitlistPublicLanding';
import { WaitlistSuccessView } from '@/components/features/waitlist/WaitlistSuccessView';
import { MarketingPageContractMarkers } from '@/components/site/MarketingPageContractMarkers';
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
import { readPlacesOpenAt } from '@/lib/waitlist/daily-place';
import { readReturnableHold } from '@/lib/waitlist/held-admission';
import { isPublicSignupClosed } from '@/lib/waitlist/public-signup-gate';
import { isWaitlistGateEnabled } from '@/lib/waitlist/settings';
import { isWaitlistPendingStatus } from '@/lib/waitlist/state-machine';
import { ReturningAdmissionCheck } from './ReturningAdmissionCheck';

function WaitlistRouteWithContract({
  children,
  recheckAdmission = false,
}: Readonly<{
  children: ReactNode;
  recheckAdmission?: boolean;
}>) {
  return (
    <>
      <MarketingPageContractMarkers />
      {recheckAdmission ? <ReturningAdmissionCheck /> : null}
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
      <WaitlistPublicLanding signupClosed />
    </WaitlistRouteWithContract>
  );
}

/**
 * What a returning artist gets: a new decision, or the time to come back when
 * today's places are used. The receipt must still render when neither can be
 * read.
 */
async function readReturnOptions(
  entryId: string
): Promise<{ recheckAdmission: boolean; placesOpenAt: string | null }> {
  try {
    const hold = await readReturnableHold(db, entryId);
    const placesOpenAt =
      hold === 'hold_capacity_full' ? await readPlacesOpenAt() : null;
    return {
      recheckAdmission: hold !== null && placesOpenAt === null,
      placesOpenAt: placesOpenAt?.toISOString() ?? null,
    };
  } catch (error) {
    await captureError('Waitlist hold unreadable on return', error, {
      route: '/waitlist',
    });
    return { recheckAdmission: false, placesOpenAt: null };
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

  // JOV-6449: gate-off post-auth must not depend on a waitlist table read.
  // Canonical WAITLIST_PENDING is enough to render the receipt.
  const waitlistGateEnabled = await isWaitlistGateEnabled();
  if (
    authResult.state === CanonicalUserState.WAITLIST_PENDING &&
    !waitlistGateEnabled
  ) {
    return (
      <WaitlistRouteWithContract>
        <WaitlistSuccessView email={authResult.context.email} />
      </WaitlistRouteWithContract>
    );
  }

  const access = authResult.context.email
    ? await getWaitlistAccess(authResult.context.email)
    : null;
  if (access?.entryId && isWaitlistPendingStatus(access.status)) {
    const [reservedHandle, returnOptions] = await Promise.all([
      getWaitlistReservedHandle(access.entryId),
      readReturnOptions(access.entryId),
    ]);
    return (
      <WaitlistRouteWithContract
        recheckAdmission={returnOptions.recheckAdmission}
      >
        <WaitlistSuccessView
          email={authResult.context.email}
          reservedHandle={reservedHandle}
          placesOpenAt={returnOptions.placesOpenAt}
        />
      </WaitlistRouteWithContract>
    );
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

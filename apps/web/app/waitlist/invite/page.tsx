import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { WaitlistInviteMessage } from '@/components/features/waitlist/WaitlistInviteMessage';
import { APP_ROUTES } from '@/constants/routes';
import { getCachedAuth, getCachedCurrentUser } from '@/lib/auth/cached';
import { getPublicPriceClaim } from '@/lib/billing/offer-truth';
import {
  enforceOnboardingRateLimit,
  getOnboardingRateLimitMessage,
} from '@/lib/onboarding/rate-limit';
import { extractClientIP } from '@/lib/utils/ip-extraction';
import {
  recordInviteOpened,
  recordInviteRedeemed,
} from '@/lib/waitlist/invite-funnel';
import { isPublicSignupClosed } from '@/lib/waitlist/public-signup-gate';
import { redeemWaitlistInviteToken } from '@/lib/waitlist/redeem';

interface WaitlistInvitePageProps {
  readonly searchParams: Promise<{ token?: string | string[] }>;
}

export default async function WaitlistInvitePage({
  searchParams,
}: WaitlistInvitePageProps) {
  const { token } = await searchParams;

  if (typeof token !== 'string' || !token.trim()) {
    if (!isPublicSignupClosed()) {
      redirect(getPublicPriceClaim('pro').ctaHref);
    }
    return (
      <WaitlistInviteMessage
        title='Invite link missing'
        body='This invite link is missing its secure token. Open the latest invite email and try again.'
      />
    );
  }

  // Invite funnel: first open of a real invite link (never throws).
  await recordInviteOpened(token);

  const { userId } = await getCachedAuth({ session: 'fresh' });
  if (!userId) {
    const redirectUrl = `${APP_ROUTES.WAITLIST_INVITE}?token=${encodeURIComponent(token)}`;
    redirect(
      `${APP_ROUTES.SIGNIN}?redirect_url=${encodeURIComponent(redirectUrl)}`
    );
  }

  const currentUser = await getCachedCurrentUser({ session: 'fresh' });
  const verifiedEmails =
    currentUser?.emailVerified === true
      ? currentUser.emailAddresses
          .map(e => e.emailAddress)
          .filter(email => email.trim().length > 0)
      : [];

  if (verifiedEmails.length === 0) {
    return (
      <WaitlistInviteMessage
        title='Verify your email'
        body='Sign in with the same verified email address that received this invite, then open the link again.'
      />
    );
  }

  const requestHeaders = await headers();
  try {
    await enforceOnboardingRateLimit({
      userId,
      ip: extractClientIP(requestHeaders),
      checkIP: true,
    });
  } catch (error) {
    const rateLimitMessage = getOnboardingRateLimitMessage(error);
    if (!rateLimitMessage) throw error;

    return (
      <WaitlistInviteMessage
        title='Too many attempts'
        body={rateLimitMessage}
      />
    );
  }

  const result = await redeemWaitlistInviteToken({
    token,
    clerkUserId: userId,
    verifiedEmails,
  });

  if (result.outcome === 'approved') {
    // Invite funnel: account created and handed into the golden path.
    await recordInviteRedeemed({ entryId: result.entryId, appUserId: userId });
    redirect(`${APP_ROUTES.START}?fresh_signup=true`);
  }

  if (result.outcome === 'signed_up') {
    redirect(APP_ROUTES.DASHBOARD);
  }

  if (result.outcome === 'expired') {
    return (
      <WaitlistInviteMessage
        title='Invite expired'
        body='This invite link has expired. Your waitlist record is still saved, and an admin can resend a fresh invite.'
      />
    );
  }

  if (result.outcome === 'email_mismatch') {
    return (
      <WaitlistInviteMessage
        title='Use the invited email'
        body='This invite belongs to a different email address. Sign in with the invited address and open the link again.'
      />
    );
  }

  return (
    <WaitlistInviteMessage
      title='Invite link invalid'
      body='This invite link is not valid. Open the latest invite email or check your waitlist status.'
    />
  );
}

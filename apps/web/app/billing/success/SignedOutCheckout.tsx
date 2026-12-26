import { headers } from 'next/headers';
import { UpgradeConfirmation } from '@/components/organisms/billing/UpgradeConfirmation';
import { APP_ROUTES } from '@/constants/routes';
import { buildProtectedAuthRedirectUrl } from '@/lib/auth/build-auth-route-url';
import { apiLimiter, getClientIP } from '@/lib/rate-limit';
import { stripe } from '@/lib/stripe/client';

// Only the opaque Stripe return can acknowledge settlement across browsers.
// No profile, plan or billing details are disclosed before authentication.
async function paymentReceived(id: string) {
  try {
    const request = new Request('https://localhost', {
      headers: await headers(),
    });
    const limit = await apiLimiter.limit(
      `checkout-return:${getClientIP(request)}`
    );
    if (!limit.success) return false;
    const session = await stripe.checkout.sessions.retrieve(
      id,
      {},
      { timeout: 5000, maxNetworkRetries: 0 }
    );
    return (
      session.mode === 'subscription' &&
      session.status === 'complete' &&
      session.payment_status === 'paid' &&
      Boolean(session.metadata?.user_id || session.metadata?.clerk_user_id)
    );
  } catch {
    return false;
  }
}

export async function SignedOutCheckout({
  returnTo,
}: {
  readonly returnTo: string;
}) {
  const id = new URLSearchParams(
    returnTo.slice(APP_ROUTES.BILLING_SUCCESS.length + 1)
  ).get('session_id');
  const valid = id && /^cs_(test|live)_[a-zA-Z0-9]{20,200}$/.test(id);
  const paid = valid && (await paymentReceived(id));
  const href = buildProtectedAuthRedirectUrl(
    APP_ROUTES.SIGNIN,
    APP_ROUTES.BILLING_SUCCESS,
    valid ? `?session_id=${id}` : ''
  );
  return (
    <UpgradeConfirmation
      kind='recovery'
      title={paid ? 'Payment received' : 'Check your payment'}
      subtitle={
        paid
          ? 'Sign in to open Jovie with the account you used at checkout.'
          : 'Sign in to check your payment before trying again.'
      }
      primary={{ label: 'Sign In', href: href + '&continue_checkout=1' }}
    />
  );
}

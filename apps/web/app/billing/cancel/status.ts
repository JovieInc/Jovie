import { getCachedAuth } from '@/lib/auth/cached';
import { stripe } from '@/lib/stripe/client';
import { getUserBillingInfoByClerkId } from '@/lib/stripe/customer-sync';

export async function checkoutExit(attempt: string | undefined) {
  if (!attempt || !/^[a-f0-9]{32}$/.test(attempt)) return 'unknown';
  try {
    const { userId } = await getCachedAuth({ session: 'fresh' });
    if (!userId) return 'unknown';
    const billing = await getUserBillingInfoByClerkId(userId);
    const customer = billing.data?.stripeCustomerId;
    if (!billing.success || !customer) return 'unknown';

    // A newer checkout in another tab says nothing about this return.
    const { data } = await stripe.checkout.sessions.list({
      customer,
      limit: 20,
    });
    const session = data.find(
      item =>
        item.customer === customer &&
        item.metadata?.clerk_user_id === userId &&
        item.cancel_url?.endsWith('/billing/cancel?attempt=' + attempt)
    );
    if (session?.status === 'complete' && session.payment_status === 'paid')
      return 'paid';
    if (session?.status === 'expired' && session.payment_status === 'unpaid')
      return 'expired';
  } catch {
    // A failed lookup cannot establish whether money moved.
  }
  return 'unknown';
}

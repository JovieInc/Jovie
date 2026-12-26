import { getCachedAuth } from '@/lib/auth/cached';
import { ensureStripeCustomer } from '@/lib/stripe/customer-sync';

export async function POST() {
  const { userId } = await getCachedAuth({ session: 'fresh' });
  if (!userId) return new Response(null, { status: 401 });
  await ensureStripeCustomer();
  return new Response(null, { status: 204 });
}

import { defineRoute } from '@/lib/api/route-pipeline';
import { signedInAccess } from '@/lib/api/signed-in-access';
import { ensureStripeCustomer } from '@/lib/stripe/customer-sync';

export const POST = defineRoute(
  {
    route: '/api/stripe/checkout/prepare',
    access: signedInAccess(),
  },
  async () => {
    await ensureStripeCustomer();
    return new Response(null, { status: 204 });
  }
);

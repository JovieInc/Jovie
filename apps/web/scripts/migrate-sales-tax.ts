import {
  migrateSubscription,
  migrationOptions,
} from '@/lib/billing/subscription-tax-migration';
import { env } from '@/lib/env-server';
import { stripe } from '@/lib/stripe/client';

async function run() {
  const { apply } = migrationOptions(
    env.STRIPE_SECRET_KEY ?? '',
    process.argv.slice(2)
  );
  for await (const sub of stripe.subscriptions.list({
    status: 'all',
    limit: 100,
    expand: ['data.customer.tax'],
  })) {
    try {
      const result = await migrateSubscription(stripe, sub, apply);
      if (result !== 'inactive') console.info(sub.id, result);
    } catch {
      console.error(
        sub.id,
        'review price tax behavior and Stripe subscription'
      );
      process.exitCode = 1;
    }
  }
}
run().catch(error => {
  console.error(
    error instanceof Error &&
      /^(Live key|Apply requires|Expected Stripe key|Sales tax is off)/.test(
        error.message
      )
      ? error.message
      : 'Stripe subscription scan failed'
  );
  process.exitCode = 1;
});

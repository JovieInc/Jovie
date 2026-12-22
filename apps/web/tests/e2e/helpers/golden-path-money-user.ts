import type { NeonQueryFunction } from '@neondatabase/serverless';

type Sql = NeonQueryFunction<false, false>;

export interface MoneyUserRow {
  id: string;
  betterAuthUserId: string;
  email: string;
  isPro: boolean;
  plan: string;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  stripePriceId: string | null;
}

/**
 * Billing state as the product resolves it: `users.plan` keeps saying 'trial'
 * after the window closes, and that account is on Free. A running trial still
 * reads 'trial', so it can never pass for an unpaid account.
 */
export async function readMoneyUser(
  sql: Sql,
  appUserId: string
): Promise<MoneyUserRow | null> {
  const [user] = await sql`
    SELECT id,
           better_auth_user_id AS "betterAuthUserId",
           email,
           is_pro AS "isPro",
           CASE WHEN plan = 'trial' AND trial_ends_at <= now() THEN 'free'
             ELSE plan END AS plan,
           stripe_customer_id AS "stripeCustomerId",
           stripe_subscription_id AS "stripeSubscriptionId",
           stripe_price_id AS "stripePriceId"
    FROM users
    WHERE id = ${appUserId}
  `;
  return (user as MoneyUserRow | undefined) ?? null;
}

/**
 * Sign-up starts the published Pro trial, which opens paid features. Bring the
 * run's own account to the end of it, so a lock proves the account is unpaid
 * and an open feature proves the payment.
 */
export async function endPublishedTrial(
  sql: Sql,
  account: { readonly appUserId: string; readonly betterAuthUserId: string }
): Promise<void> {
  const ended = await sql`
    UPDATE users
    SET trial_ends_at = now() - interval '1 minute'
    WHERE id = ${account.appUserId}
      AND better_auth_user_id = ${account.betterAuthUserId}
      AND plan = 'trial'
      AND trial_ends_at > now()
      AND is_pro IS NOT TRUE
      AND stripe_subscription_id IS NULL
    RETURNING id
  `;
  if (ended.length !== 1) {
    throw new Error(
      'Sign-up did not start the published Pro trial, so there is no trial to end'
    );
  }
}

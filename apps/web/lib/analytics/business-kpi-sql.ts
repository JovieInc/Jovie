import 'server-only';

import { sql as drizzleSql, type SQL } from 'drizzle-orm';
import { externalAccountSql } from '@/lib/accounts/internal-account';

/** The `signups` KPI population, expressed over the query's users alias. */
export function signupsSql(deletedAt: SQL, email: SQL, accountClass: SQL): SQL {
  return drizzleSql`${deletedAt} IS NULL AND ${externalAccountSql(email, accountClass)}`;
}

/** The `free_to_paid_conversion` KPI predicate within the signup population. */
export function freeToPaidConversionSql(subscriptionId: SQL): SQL {
  return drizzleSql`${subscriptionId} IS NOT NULL`;
}

/** Historical paid transitions, keyed to the durable provider-backed receipt. */
export function paidSignupEventSql(eventType: SQL): SQL {
  return drizzleSql`${eventType} = 'subscription_created'`;
}

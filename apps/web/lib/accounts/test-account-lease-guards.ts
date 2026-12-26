import { sql as drizzleSql, type SQL } from 'drizzle-orm';
import { testAccountLeases } from '@/lib/db/schema/test-account-leases';

// Qualified explicitly: inside a subquery on test_account_leases an
// unqualified `email` / `created_at` would bind to the lease row.
export const USERS_EMAIL = drizzleSql.raw('"users"."email"');
const USERS_CREATED_AT = drizzleSql.raw('"users"."created_at"');

/** An open lease covers this exact address. */
function openLeaseFor() {
  return drizzleSql`select 1 from ${testAccountLeases}
    where ${testAccountLeases.email} = lower(${USERS_EMAIL})
      and ${testAccountLeases.closedAt} is null`;
}

/** The address has an open, expired lease that predates the account. */
export function expiredLeaseGuard(now: Date): SQL {
  return drizzleSql`exists (${openLeaseFor()}
      and ${testAccountLeases.expiresAt} <= ${now}
      and ${USERS_CREATED_AT} >= ${testAccountLeases.createdAt})`;
}

/** No open lease: the legacy families never touch a leased account. */
export function unleasedGuard(): SQL {
  return drizzleSql`not exists (${openLeaseFor()})`;
}

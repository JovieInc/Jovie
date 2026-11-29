// Time-boxed fixture grants (B13): the grant service, its command and the
// read-time admin expiry threaded through server-only auth and billing reads.
// Split from pr-visual-non-rendering-files.mjs to stay under the size-500 guard.
export const TEST_ACCOUNT_GRANT_FILES = [
  'apps/web/app/api/cron/billing-reconciliation/route.ts',
  'apps/web/app/api/dashboard/retargeting/ad-creative/route.tsx',
  'apps/web/app/onboarding/actions/connect-spotify.ts',
  'apps/web/lib/accounts/test-account-grant-command.ts',
  'apps/web/lib/accounts/test-account-grant-revoke.ts',
  'apps/web/lib/accounts/test-account-grants.ts',
  'apps/web/lib/admin/effective-admin.ts',
  'apps/web/lib/admin/role-cache.ts',
  'apps/web/lib/admin/roles.ts',
  'apps/web/lib/auth/dev-test-auth.server.ts',
  'apps/web/lib/auth/proxy-state.ts',
  'apps/web/lib/db/queries/shared.ts',
  'apps/web/lib/db/schema/auth.ts',
  'apps/web/lib/db/schema/test-account-grants.ts',
  'apps/web/lib/stripe/customer-sync/types.ts',
];

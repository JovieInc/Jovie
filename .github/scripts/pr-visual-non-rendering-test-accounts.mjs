// Test accounts, dogfood probes and synthetic fixtures.
export const TEST_ACCOUNTS_FILES = [
  'apps/web/app/api/internal/test-accounts/release/route.ts',
  'apps/web/app/api/internal/test-accounts/route.ts',
  'apps/web/lib/accounts/dogfood-tmp-cleanup.ts',
  'apps/web/lib/accounts/test-account-cleanup-run.server.ts',
  'apps/web/lib/accounts/test-account-lease-client.ts',
  'apps/web/lib/accounts/test-account-lease.ts',
  // Moved to lib/api/cron-bearer-access.ts; a move also counts as a deletion.
  'apps/web/lib/accounts/test-account-lease-access.ts',
  'apps/web/lib/api/cron-bearer-access.ts',
  'apps/web/lib/cron/outreach-batch-size.ts',
  'apps/web/lib/db/schema/test-account-leases.ts',
  // Test-account lease service, its cron-bearer routes and the scheduled
  // cleanup job: HTTP and SQL only, certified by their PGlite proof tests.
  'apps/web/app/api/cron/cleanup-dogfood-accounts/route.ts',
  'apps/web/app/api/cron/frequent/route.ts',
  // Shipped-fix deploy stamp fired from the frequent cron: one idempotent
  // bearer POST, no markup and no rendering consumer. The boot and cron
  // suites prove both halves of the move.
  'apps/web/lib/recovery/shipped-fix-stamp-cron.server.ts',
  // Read-only daily dogfood probe; its route suite and unit tests prove it.
  'apps/web/lib/dogfood/account-truth.ts',
  'apps/web/lib/dogfood/presence-truth.ts',
  // Synthetic fixture plans, SQL reconciliation and DB-host validation only.
  // PGlite/guard suites and the exact-deployment semantic canary prove them.
  'apps/web/lib/synthetic/crawl-content-fixture.server.ts',
  'apps/web/lib/synthetic/crawl-content-fixture.ts',
  'apps/web/lib/synthetic/staging-release-fixture.ts',
  // Provisioning is invoked only by the private launch operator CLI.
  'apps/web/lib/synthetic/provision-private-launch-fixture.server.ts',
  // Used by the standalone /you seed CLI and its tests.
  'apps/web/lib/synthetic/you-proof-db-store.ts',
  // Dev test persona emails and deterministic ids; no markup, proven by its unit tests.
  'apps/web/lib/auth/dev-test-auth-identity.ts',
];

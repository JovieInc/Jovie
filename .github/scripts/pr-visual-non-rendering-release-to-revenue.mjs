// Release-to-revenue drafting, link checks, approval and delivery.
export const RELEASE_TO_REVENUE_FILES = [
  // Daily health check that opens our own profile page and answers with JSON.
  'apps/web/app/api/cron/public-profile-canary/route.ts',
  // These build text, read links and dates, and return data without markup.
  'apps/web/lib/release-to-revenue/distribution-draft-decision-route.ts',
  'apps/web/lib/release-to-revenue/distribution-drafts.ts',
  'apps/web/lib/release-to-revenue/draft-generation.ts',
  'apps/web/lib/release-to-revenue/draft-readiness.ts',
  'apps/web/lib/release-to-revenue/link-check.ts',
  'apps/web/lib/release-to-revenue/store-listing.ts',
  'apps/web/lib/release-to-revenue/types.ts',
  'apps/web/lib/release-to-revenue/workflows/initialize-run.ts',
];

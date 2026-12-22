// Smart links: create/read/reuse JSON and store helpers, no paint
export const SMART_LINK_FILES = new Set([
  // Public Jovie Link create/read/reuse (JOV-7663, JOV-16517): JSON create
  // route, Drizzle table, and store/canonical/principal/resolve helpers. The /l/[code]
  // and claim pages own paint; their route suites + create-read-reuse proof
  // certify behavior.
  'apps/web/app/api/links/route.ts',
  'apps/web/lib/db/schema/smart-links.ts',
  'apps/web/lib/smart-link-mvp/canonical.ts',
  'apps/web/lib/smart-link-mvp/contract.ts',
  'apps/web/lib/smart-link-mvp/match.ts',
  'apps/web/lib/smart-link-mvp/page-metadata.ts',
  'apps/web/lib/smart-link-mvp/principal.ts',
  'apps/web/lib/smart-link-mvp/resolve.ts',
  'apps/web/lib/smart-link-mvp/store.ts',
]);

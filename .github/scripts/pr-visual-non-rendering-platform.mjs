// Database, environment, HTTP, flags, health and rate limits.
export const PLATFORM_FILES = [
  'apps/web/lib/a11y/modal-focus-boundary.ts', // focus trap: no paint
  'apps/web/lib/privacy/data-classes.ts',
  'apps/web/lib/db/client/connection.ts',
  'apps/web/lib/db/client/schema-db.ts',
  'apps/web/lib/db/client/types.ts',
  'apps/web/lib/db/schema/api-keys.ts',
  'apps/web/lib/db/schema/creator-person-facts.ts',
  'apps/web/lib/db/schema/enums.ts',
  'apps/web/lib/db/schema/index.ts',
  'apps/web/lib/db/schema/profile-creation-attributions.ts',
  'apps/web/lib/domain/write-registry.json',
  'apps/web/lib/rate-limit/ai-egress.ts',
  'apps/web/lib/rate-limit/config.ts',
  'apps/web/lib/rate-limit/index.ts',
  'apps/web/lib/rate-limit/limiters.ts',
  'apps/web/lib/rate-limit/outage-policy.ts',
  'apps/web/lib/rate-limit/utils.ts', // HTTP response headers and quota helpers
  // TIM-277: Cache-Control policy returns header objects for next.config and
  // renders nothing; next-config-cache-headers.test.ts covers every value.
  'apps/web/lib/routing/cache-header-policy.js',
  // GitHub App installation permission helpers return token payloads, not UI.
  'apps/web/lib/github/hud-token.server.ts',
  // Authenticated runtime database attestation and startup checks return no markup.
  'apps/web/app/api/health/db/route.ts',
  'apps/web/lib/startup/db-host-guard.ts',
  'apps/web/lib/startup/database-isolation-proof.ts',
  // JOV-16647: pathname predicate for the no-profile redirect; returns a
  // boolean, no markup. ProfileCompletionRedirect carries the capture.
  'apps/web/app/app/(shell)/account-level-settings-routes.ts',
  // Golden-path receipt ingest: JSON in, JSON out; the route suite proves it.
  'apps/web/app/api/internal/ovie/golden-path-evidence/route.ts',
  // Outbound fetch wrappers (timeout, Retry-After retries); bounded-fetch tests prove behavior.
  'apps/web/lib/http/bounded-fetch.ts',
  'apps/web/lib/http/server-fetch.ts',
  'apps/web/lib/http/parse-json.ts',
  // Server-side flag decisions: they return values and render nothing.
  'apps/web/lib/flags/registry.ts',
  'apps/web/lib/flags/server.ts',
  // Repository guidance; no rendered route or application import consumes it.
  'apps/web/app/exp/README.md',
  'apps/web/lib/queries/README.md',
  // Server env schema: validation only, renders nothing.
  'apps/web/lib/env-server-schema.ts',
  // JOV-16631 adds comp card storage without any rendering consumers.
  'apps/web/lib/db/schema/creator-comp-cards.ts',
  // JOV-17313: canary HTTP evaluation and Vercel edge classification return receipts, not UI.
  'apps/web/lib/canaries/auth-signup-onboarding.ts',
  'apps/web/lib/canaries/m2-revenue-path.ts',
  'apps/web/lib/canaries/vercel-edge.ts',
];

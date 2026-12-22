// Account erasure/export and Sentry scrubbing server code: it returns JSON,
// deletes rows or rewrites event payloads and renders no markup. Split from
// pr-visual-non-rendering-files.mjs to stay under the size-500 guard (JOVI-189).
export const PRIVACY_DATA_FILES = [
  // Account delete/export handlers return JSON status only; the delete-route,
  // export-route and unit suites prove the behavior.
  'apps/web/app/api/account/delete/erasure.ts',
  'apps/web/app/api/account/delete/route.ts',
  'apps/web/app/api/account/export/route.ts',
  // Sentry config and beforeSend scrubbing run in the server runtime before
  // any render; tests/unit/lib/sentry proves the redaction.
  'apps/web/lib/sentry/config.ts',
  'apps/web/lib/sentry/redact-sensitive.ts',
  'apps/web/lib/sentry/scrub-event.ts',
  // Who may read what (JOV-17810, JOV-17816): these answer with JSON, a
  // cookie, an address or a yes/no. The library-share, rider, mobile and
  // ip-extraction unit suites prove the behavior; a screenshot cannot.
  'apps/web/app/actions/spotify.ts',
  'apps/web/app/api/library/share-drops/[token]/unlock/route.ts',
  'apps/web/app/api/mobile/v1/audience/highlights/route.ts',
  'apps/web/app/api/mobile/v1/me/route.ts',
  'apps/web/lib/audit/ingest.ts',
  'apps/web/lib/library-share/access-cookie.ts',
  'apps/web/lib/library-share/access.ts',
  'apps/web/lib/library-share/service.ts',
  'apps/web/lib/library-share/types.ts',
  'apps/web/lib/rider/access.server.ts',
  'apps/web/lib/security/signed-envelope.server.ts',
  'apps/web/lib/utils/ip-extraction.ts',
  // Release ownership, the visitor address purge and the spend rule: JSON,
  // row updates and numbers. Their unit suites run on real rows.
  'apps/web/app/api/chat/album-art/apply/route.ts',
  'apps/web/app/api/chat/album-art/create-release-and-apply/route.ts',
  'apps/web/app/api/cron/purge-pixel-ips/route.ts',
  'apps/web/lib/ovie/spend-preflight.ts',
  'apps/web/lib/privacy/pixel-ip-purge.server.ts',
  'apps/web/lib/services/album-art/apply.ts',
];

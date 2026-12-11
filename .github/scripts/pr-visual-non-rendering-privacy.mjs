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
];

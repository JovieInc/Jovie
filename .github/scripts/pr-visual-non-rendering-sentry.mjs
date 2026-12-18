// JOV-16055: Sentry initialization and build policy emit no markup. They are
// imported by the SDK configs and the Next build, never rendered, and their
// unit tests (sentry-config, sentry-runtime-config, build-config) prove behavior.
export const SENTRY_BACKEND_FILES = [
  'apps/web/lib/sentry/build-config.cjs',
  'apps/web/lib/sentry/build-config.mjs',
  'apps/web/lib/sentry/config.ts',
];

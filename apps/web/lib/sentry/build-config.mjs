/**
 * Build-time Sentry environment and source-map upload policy.
 *
 * Preview and production both compile with NODE_ENV=production. The SDK would
 * otherwise tag both as production and page on staging Stripe webhooks.
 * Release-gate queries already filter `environment:vercel-production`.
 *
 * @param {string | undefined} value
 * @returns {'vercel-preview' | 'vercel-production' | undefined}
 */
export function mapSentryTarget(value) {
  const target = typeof value === 'string' ? value.trim() : '';
  if (target === 'preview' || target === 'vercel-preview') {
    return 'vercel-preview';
  }
  if (target === 'production' || target === 'vercel-production') {
    return 'vercel-production';
  }
  return undefined;
}

/**
 * @param {NodeJS.ProcessEnv} env
 * @returns {'vercel-preview' | 'vercel-production' | 'development'}
 */
export function resolveSentryEnvironment(env) {
  // Prebuilt workflows declare the target because `vercel build` may run
  // before hosted system variables are visible. An explicit declaration wins
  // over a leaked Doppler VERCEL_ENV.
  const declared = env.NEXT_PUBLIC_SENTRY_ENVIRONMENT;
  if (typeof declared === 'string' && declared.trim()) {
    return mapSentryTarget(declared) ?? 'development';
  }
  // VERCEL_ENV alone is not a Vercel runtime. Doppler pulls and local QA can
  // carry a leaked value (JOV-4382). Real deployments set VERCEL=1.
  if (env.VERCEL === '1') {
    return mapSentryTarget(env.VERCEL_ENV) ?? 'development';
  }
  return 'development';
}

/**
 * @param {string | undefined} token
 * @returns {string | undefined}
 */
const REDACTED_PULL_TOKEN = ['[', 'SENSITIVE', ']'].join('');

/**
 * @param {string | undefined} token
 * @returns {string | undefined}
 */
export function usableSentryAuthToken(token) {
  const trimmed = typeof token === 'string' ? token.trim() : '';
  // vercel pull writes a non-token placeholder for sensitive-typed vars.
  if (!trimmed || trimmed === REDACTED_PULL_TOKEN) return undefined;
  return trimmed;
}

/**
 * @param {NodeJS.ProcessEnv} env
 * @returns {string | undefined}
 */
export function resolveSentryRelease(env) {
  for (const value of [
    env.NEXT_PUBLIC_SENTRY_RELEASE,
    env.VERCEL_GIT_COMMIT_SHA,
    env.NEXT_PUBLIC_BUILD_SHA,
  ]) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return undefined;
}

/**
 * @param {NodeJS.ProcessEnv} env
 * @param {string | undefined} authToken
 */
export function getSentryBuildConfig(env, authToken) {
  const token = usableSentryAuthToken(authToken);
  const environment = resolveSentryEnvironment(env);
  const release = resolveSentryRelease(env);
  // Keep the existing upload gate: a usable token plus a production compile
  // or any Vercel target. Absent tokens must not fail local or PR builds.
  const enablePlugin = Boolean(
    token && (env.NODE_ENV === 'production' || env.VERCEL_ENV)
  );
  const pluginOptions = enablePlugin
    ? {
        org: 'jovie',
        project: 'jovie-web',
        authToken: token,
        ...(release ? { release: { name: release } } : {}),
        silent: !env.CI,
        widenClientFileUpload: true,
        sourcemaps: { deleteSourcemapsAfterUpload: true },
        tunnelRoute: '/monitoring',
      }
    : undefined;
  // The plugin instruments bundled packages at build time, so the SDK's runtime
  // module hook only slows cold starts. Without the plugin the hook has to stay.
  // An alias, because the SDK's own opt-outs still load the hook's module.
  const turbopackAliases = pluginOptions
    ? {
        '@sentry/server-runtime-injection/register':
          './lib/sentry/no-runtime-injection.mjs',
      }
    : {};

  return { environment, release, pluginOptions, turbopackAliases };
}

function getSentryBuildConfig(env, authToken) {
  // Prebuilt workflows declare the target because local Vercel CLI builds may
  // lack Vercel's hosted system environment variables.
  const target = env.NEXT_PUBLIC_SENTRY_ENVIRONMENT || env.VERCEL_ENV;
  // Keep the existing Sentry environment names used by the release error gate.
  const environment =
    target === 'preview' || target === 'production'
      ? `vercel-${target}`
      : 'development';
  const release =
    env.NEXT_PUBLIC_SENTRY_RELEASE ||
    env.VERCEL_GIT_COMMIT_SHA ||
    env.NEXT_PUBLIC_BUILD_SHA;

  const enablePlugin =
    authToken && (env.NODE_ENV === 'production' || Boolean(env.VERCEL_ENV));

  const pluginOptions = enablePlugin
    ? {
        org: 'jovie',
        project: 'jovie-web',
        authToken,
        release: { name: release },
        silent: !env.CI,
        widenClientFileUpload: true,
        sourcemaps: { deleteSourcemapsAfterUpload: true },
        tunnelRoute: '/monitoring',
      }
    : undefined;

  return { environment, release, pluginOptions };
}

module.exports = { getSentryBuildConfig };

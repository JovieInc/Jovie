import { expect, test } from '@playwright/test';

test('Sentry runtime config loads through the Storybook browser module graph', async ({
  page,
}) => {
  await page.goto('/iframe.html?id=shadcn-button--primary&viewMode=story', {
    waitUntil: 'domcontentloaded',
  });

  const result = await page.evaluate(async () => {
    const configUrl = new URL('/lib/sentry/config.ts', window.location.href);
    const buildConfigUrl = new URL(
      '/lib/sentry/build-config.mjs',
      window.location.href
    );
    const config = await import(configUrl.href);
    const buildConfig = await import(buildConfigUrl.href);
    return {
      baseConfig: typeof config.getBaseClientConfig,
      previewEnvironment: buildConfig.resolveSentryEnvironment({
        NEXT_PUBLIC_SENTRY_ENVIRONMENT: 'preview',
      }),
    };
  });

  expect(result).toEqual({
    baseConfig: 'function',
    previewEnvironment: 'vercel-preview',
  });
});

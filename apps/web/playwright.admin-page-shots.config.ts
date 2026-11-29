import { defineConfig, devices } from '@playwright/test';

/**
 * Dedicated config for `.github/workflows/admin-page-shots.yml`. The capture
 * file does not end in `.spec.ts`, so no other Playwright run picks it up.
 * No web server, no global setup and no auth-setup project: it targets the
 * exact production origin in BASE_URL and signs in itself.
 */
const baseURL = process.env.BASE_URL;
if (!baseURL || !/^https:\/\//u.test(baseURL)) {
  throw new Error(
    'playwright.admin-page-shots.config.ts needs an https BASE_URL.'
  );
}

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: /admin-page-shots\.capture\.ts$/u,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  reporter: 'line',
  timeout: 240_000,
  use: {
    baseURL,
    trace: 'off',
    video: 'off',
    screenshot: 'off',
    storageState: { cookies: [], origins: [] },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});

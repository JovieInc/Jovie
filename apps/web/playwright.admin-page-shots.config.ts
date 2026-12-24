import { defineConfig, devices } from '@playwright/test';
import { syntheticTrafficHeaders } from './tests/e2e/utils/vercel-automation-headers';

/**
 * Dedicated config for `.github/workflows/admin-page-shots.yml`. The capture
 * file does not end in `.spec.ts`, so no other Playwright run picks it up.
 * No web server, no global setup and no auth-setup project: it targets the
 * exact production origin in BASE_URL and signs in itself.
 */
// The capture file refuses to run unless this is an exact https origin, so
// loading the config (as the artifact policy tests do) never throws.
const baseURL = process.env.BASE_URL;

export default defineConfig({
  captureGitInfo: { commit: false, diff: false },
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
    extraHTTPHeaders: syntheticTrafficHeaders(baseURL),
    trace: 'off',
    video: 'off',
    screenshot: 'off',
    storageState: { cookies: [], origins: [] },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});

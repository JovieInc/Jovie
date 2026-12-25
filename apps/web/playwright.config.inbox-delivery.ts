import { defineConfig, devices } from '@playwright/test';
import {
  E2E_DEFAULT_GEO_HEADERS,
  syntheticTrafficHeaders,
} from './tests/e2e/utils/vercel-automation-headers';

/**
 * Inbox delivery proof (JOV-17790). Started only by
 * scripts/golden-path-walk/run-inbox-delivery.mjs, against production. No
 * retries: a second attempt could sign in to the account the first created.
 */
export default defineConfig({
  captureGitInfo: { commit: false, diff: false },
  testDir: './tests/e2e',
  testMatch: ['prod-inbox-delivery.spec.ts'],
  forbidOnly: true,
  retries: 0,
  workers: 1,
  reporter: [['line']],
  timeout: 210_000,
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'https://jov.ie',
    trace: 'off',
    screenshot: 'off',
    launchOptions: {
      env: { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' },
    },
    video: 'off',
    extraHTTPHeaders: {
      ...E2E_DEFAULT_GEO_HEADERS,
      ...syntheticTrafficHeaders('https://jov.ie'),
    },
    storageState: { cookies: [], origins: [] },
  },
});

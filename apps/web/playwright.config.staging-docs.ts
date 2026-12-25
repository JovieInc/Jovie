import { defineConfig, devices } from '@playwright/test';
import {
  E2E_DEFAULT_GEO_HEADERS,
  syntheticTrafficHeaders,
  vercelAutomationHeaders,
} from './tests/e2e/utils/vercel-automation-headers';

const baseURL = 'https://staging.jov.ie';

export default defineConfig({
  captureGitInfo: { commit: false, diff: false },
  testDir: './tests/e2e',
  testMatch: '**/canary-release-documents-journey.spec.ts',
  forbidOnly: true,
  workers: 1,
  reporter: 'line',
  use: {
    ...devices['Desktop Chrome'],
    baseURL,
    trace: process.env.CI ? 'off' : 'on-first-retry',
    actionTimeout: 30_000,
    navigationTimeout: 60_000,
    extraHTTPHeaders: {
      ...vercelAutomationHeaders().headers,
      ...syntheticTrafficHeaders(baseURL),
      ...E2E_DEFAULT_GEO_HEADERS,
    },
  },
});

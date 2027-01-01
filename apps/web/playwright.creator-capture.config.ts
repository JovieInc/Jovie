import { defineConfig } from '@playwright/test';
import { E2E_DEFAULT_GEO_HEADERS } from './tests/e2e/utils/vercel-automation-headers';

// Only this explicit config matches the capture. Start a fresh local server
// with the same synthetic database that the fixture verifies and seeds.
export default defineConfig({
  captureGitInfo: { commit: false, diff: false },
  forbidOnly: true,
  testDir: './tests/e2e',
  testMatch: '**/creator.capture.ts',
  timeout: 20 * 60_000,
  reporter: 'line',
  use: {
    baseURL: 'http://localhost:3100',
    viewport: { width: 1470, height: 920 },
    extraHTTPHeaders: E2E_DEFAULT_GEO_HEADERS,
    serviceWorkers: 'block',
    trace: process.env.CI ? 'off' : 'on-first-retry',
    actionTimeout: 2500,
    navigationTimeout: 30_000,
  },
  webServer: {
    command:
      'HOSTNAME=localhost PORT=3100 node .next/standalone/apps/web/server.js',
    url: 'http://localhost:3100',
    timeout: 60_000,
  },
});

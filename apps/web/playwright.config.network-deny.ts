import { defineConfig } from '@playwright/test';

export default defineConfig({
  captureGitInfo: { commit: false, diff: false },
  forbidOnly: true,
  reporter: [['line'], ['json', { outputFile: 'test-results/results.json' }]],
  testDir: './tests/e2e',
  testMatch: 'network-deny.spec.ts',
  use: {
    browserName: 'chromium',
    serviceWorkers: 'block',
    trace: process.env.CI ? 'off' : 'on-first-retry',
    video: 'off',
    screenshot: 'off',
  },
  workers: 1,
});

import { defineConfig } from '@playwright/test';

export default defineConfig({
  captureGitInfo: { commit: false, diff: false },
  testDir: './tests/e2e',
  testMatch: ['**/*.live.spec.ts', '**/*.live.test.ts'],
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 60_000,
  reporter: [
    ['line'],
    [
      'json',
      {
        outputFile:
          process.env.PLAYWRIGHT_JSON_OUTPUT_FILE ??
          'test-results/live-contract/results.json',
      },
    ],
  ],
  use: {
    trace: process.env.CI ? 'off' : 'on-first-retry',
    video: 'off',
    screenshot: 'off',
  },
});

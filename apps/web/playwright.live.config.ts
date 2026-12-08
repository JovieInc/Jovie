import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  testMatch: ['**/*.live.spec.ts', '**/*.live.test.ts'],
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 60_000,
  reporter: 'line',
  use: { trace: 'off', video: 'off', screenshot: 'off' },
});

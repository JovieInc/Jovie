import { defineConfig } from '@playwright/test';
import baseConfig from './playwright.config';

// The crawl spends its whole budget on one pass, so it has its own config:
// the default one never matches it, and a retry would only run out the job.
export default defineConfig({
  ...baseConfig,
  testMatch: '**/app-crawl.capture.ts',
  retries: 0,
});

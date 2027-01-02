import type { Browser, BrowserContext, Page } from '@playwright/test';
import { syntheticBrowser } from '../../../scripts/lib/synthetic-browser.cjs';

const NETWORK_IDLE_TIMEOUT_MS = 10_000;

/** Playwright context with synthetic-visit headers for perf guards. */
async function newPerfBrowserContext(
  browser: Browser,
  options: NonNullable<Parameters<Browser['newContext']>[0]>
): Promise<BrowserContext> {
  return browser.newContext(syntheticBrowser(options));
}

/**
 * An idle timeout never fails a sample, but it costs the full wait on every
 * load. Say so, because a silent one hid 15 minutes per release (JOV-17882).
 */
async function waitForNetworkIdle(page: Page): Promise<void> {
  await page
    .waitForLoadState('networkidle', { timeout: NETWORK_IDLE_TIMEOUT_MS })
    .catch(() => {
      console.warn(
        `Network still busy after ${NETWORK_IDLE_TIMEOUT_MS}ms at ${page.url()}; a request on this page never finished.`
      );
    });
}

export const perfBrowser = {
  newContext: newPerfBrowserContext,
  waitForNetworkIdle,
} as const;

export { waitForNetworkIdle };

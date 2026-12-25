import type { Page } from '@playwright/test';

const NETWORK_IDLE_TIMEOUT_MS = 10_000;

/**
 * An idle timeout never fails a sample, but it costs the full wait on every
 * load. Say so, because a silent one hid 15 minutes per release (JOV-17882).
 */
export async function waitForNetworkIdle(page: Page): Promise<void> {
  await page
    .waitForLoadState('networkidle', { timeout: NETWORK_IDLE_TIMEOUT_MS })
    .catch(() => {
      console.warn(
        `Network still busy after ${NETWORK_IDLE_TIMEOUT_MS}ms at ${page.url()}; a request on this page never finished.`
      );
    });
}

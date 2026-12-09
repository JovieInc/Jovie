import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Page } from '@playwright/test';

// /start paints DSP images directly in the browser, outside the Node fetch seam.
export async function installProviderFixtureImages(page: Page) {
  const body = readFileSync(
    resolve(__dirname, '../../public/brand-logos/black-hole-recordings.png')
  );
  await page.route('https://i.scdn.co/**', route => {
    if (
      new URL(route.request().url()).pathname !== '/image/golden-path-fixture'
    )
      return route.abort('blockedbyclient');
    return route.fulfill({ contentType: 'image/png', body });
  });
}

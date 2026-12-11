import { test } from '@playwright/test';
import {
  assertOverlayColumnParity,
  OVERLAY_PARITY_VIEWPORTS,
} from './marketing-optical-grid-overlay';

export function registerMarketingOpticalGridParityTests() {
  test.describe('Marketing optical grid overlay parity', () => {
    test.describe.configure({ mode: 'serial', retries: 0 });
    for (const viewport of OVERLAY_PARITY_VIEWPORTS) {
      test(`certifies every marketing route overlay column at ${viewport.id}`, async ({
        page,
      }) => {
        await assertOverlayColumnParity(page, '/smart-links', viewport);
      });
    }
  });
}

import type { Page } from '@playwright/test';
import type { TimActionsResponse } from '@/lib/hud/linear-actions';

/**
 * The operator inbox merges the approval queue, Linear requests and design
 * proposals. Each is a live company source, so admin captures answer an empty
 * queue (JOV-17969).
 */
export async function stubEmptyOperatorInbox(page: Page) {
  await page.route('**/api/ovie/inbox', route =>
    route.fulfill({ json: { cases: [], issues: [] } })
  );
  await page.route('**/api/admin/hud/tim-actions', route =>
    route.fulfill({
      json: {
        issues: [],
        fetchedAt: '2099-01-01T12:00:00.000Z',
        available: true,
        observation: 'empty',
        errorMessage: null,
      } satisfies TimActionsResponse,
    })
  );
  await page.route('**/api/admin/design-lab/proposals', route =>
    route.fulfill({ json: { proposals: [] } })
  );
}

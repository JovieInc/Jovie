import { expect, type Page, type Request } from '@playwright/test';

/**
 * Wait for every `/api/` request the page has started to finish. The proofs
 * revisit their route per viewport, and that navigation cancels whatever is
 * still in flight, which reads as a failed request. Settling first also means a
 * slow response that fails is seen by the checks instead of being cancelled.
 */
export function createApiRequestSettler(page: Page): () => Promise<void> {
  const pending = new Set<Request>();
  page.on('request', request => {
    if (new URL(request.url()).pathname.startsWith('/api/')) {
      pending.add(request);
    }
  });
  page.on('requestfinished', request => pending.delete(request));
  page.on('requestfailed', request => pending.delete(request));

  return async () => {
    await expect
      .poll(() => [...pending].map(request => request.url()))
      .toEqual([]);
  };
}

import { describe, expect, it } from 'vitest';
import { runM2RevenuePathCanary } from './m2-revenue-path';

describe('unanswered steps', () => {
  it('separates a request that got no answer from a failing response', async () => {
    const run = (fetchImpl: typeof fetch) =>
      runM2RevenuePathCanary({ baseUrl: 'https://jov.ie', fetchImpl });
    const timedOut = await run(async () => {
      throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
    });
    const serverError = await run(
      async () => new Response('broken', { status: 500 })
    );

    expect(timedOut.pass).toBe(false);
    expect(timedOut.steps.every(step => step.unanswered === true)).toBe(true);
    expect(serverError.pass).toBe(false);
    expect(serverError.steps.some(step => step.unanswered)).toBe(false);
  });
});

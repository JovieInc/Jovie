import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const mockToken = vi.hoisted(() => vi.fn());
const mockRest = vi.hoisted(() => vi.fn());

vi.mock('@/lib/github/hud-token.server', () => ({
  resolveHudGithubToken: mockToken,
}));

vi.mock('@/lib/api-client/server', () => ({
  createWebGitHubClient: () => ({ rest: mockRest }),
}));

import { CLEAN_MERGES_REPORT_URL } from './clean-merges';
import { readShippingRegistry } from './read.server';

describe('readShippingRegistry signed fetch', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    mockToken.mockResolvedValue('hud-token');
    mockRest.mockResolvedValue({
      status: 200,
      json: () => ({ sha: 'abc' }),
    });
    globalThis.fetch = vi.fn(async () =>
      Response.json({ schema: 'jovie.clean-merges/v1' })
    ) as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('refuses redirects when the clean-merges read carries Authorization', async () => {
    await readShippingRegistry(new Date('2026-12-31T12:00:00.000Z'));
    const signed = vi
      .mocked(globalThis.fetch)
      .mock.calls.find(([url]) => url === CLEAN_MERGES_REPORT_URL);
    expect(signed?.[1]).toEqual(
      expect.objectContaining({
        cache: 'no-store',
        redirect: 'error',
        headers: expect.objectContaining({
          Authorization: 'Bearer hud-token',
        }),
      })
    );
    const unsigned = vi
      .mocked(globalThis.fetch)
      .mock.calls.filter(([url]) => url !== CLEAN_MERGES_REPORT_URL);
    expect(unsigned.length).toBeGreaterThan(0);
    for (const [, init] of unsigned) {
      expect(init).toEqual(expect.objectContaining({ redirect: 'follow' }));
      expect(init?.headers).toBeUndefined();
    }
  });
});

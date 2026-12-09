import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllEnvs();
});

it('imports the Library search benchmark config without opting in', async () => {
  vi.stubEnv('LIBRARY_SEARCH_PERFORMANCE', undefined);

  await expect(
    import('../../../playwright.config.library-search-performance')
  ).resolves.toMatchObject({
    default: { testMatch: '**/library-search-performance-ratchet.bench.ts' },
  });
});

import { describe, expect, it, vi } from 'vitest';
import { GoogleSerpApiProvider } from './google-serpapi';
import type { ProfileSearchProvider } from './provider';

describe('localized Google observations', () => {
  it('passes the city to the provider and preserves the observation context', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        search_metadata: { id: 'sample-id' },
        search_parameters: {
          location_used: 'Los Angeles, California, United States',
        },
        organic_results: [
          { position: 1, title: 'Tim White', link: 'https://jov.ie/tim' },
        ],
      })
    );
    const now = new Date('2026-11-22T12:00:00Z');
    const provider: ProfileSearchProvider = new GoogleSerpApiProvider({
      apiKey: 'fixture-key',
      fetchImpl,
      now: () => now,
    });
    const location = 'Los Angeles, California, United States';
    const observation = await provider.search({
      query: 'Tim White producer',
      market: 'US',
      locale: 'en',
      device: 'desktop',
      limit: 10,
      location,
    });
    const url = new URL(String(fetchImpl.mock.calls[0][0]));
    expect(url.searchParams.get('location')).toBe(location);
    expect(url.searchParams.get('gl')).toBe('us');
    expect(observation).toMatchObject({
      fetchedAt: now,
      request: { location },
      usage: { searchId: 'sample-id', locationUsed: location },
    });
  });
});

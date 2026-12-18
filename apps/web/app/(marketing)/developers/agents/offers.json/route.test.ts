import { describe, expect, it } from 'vitest';
import { LISTING } from '@/lib/agent-distribution/listing';
import { GET } from './route';

describe('marketplace offer metadata', () => {
  it('publishes prepared listings without advertising provider install URLs', async () => {
    const response = GET();

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(await response.json()).toEqual({
      schemaVersion: 1,
      name: LISTING.name,
      description: LISTING.oneLiner,
      publisher: LISTING.company,
      url: `${LISTING.docsUrl}#marketplace-listings`,
      documentationUrl: LISTING.docsUrl,
      listings: ['ChatGPT', 'Claude', 'Grok', 'Muse'].map(platform => ({
        platform,
        status: 'prepared',
      })),
    });
  });
});

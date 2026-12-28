import {
  getRedirectUrl,
  unstable_getResponseFromNextConfig,
} from 'next/experimental/testing/server';
import { describe, expect, it } from 'vitest';
import nextConfig from '../../../next.config.js';

describe('jov.ie/jovie', () => {
  it.each(['/jovie', '/Jovie', '/JOVIE'])(
    'sends %s to the homepage until Jovie has its own profile',
    async path => {
      const response = await unstable_getResponseFromNextConfig({
        url: `https://jov.ie${path}?utm_source=signature`,
        nextConfig: { redirects: nextConfig.redirects },
      });

      // Temporary, so browsers keep no copy once the profile goes live.
      expect(response.status).toBe(307);
      const target = new URL(getRedirectUrl(response) ?? '');
      expect(target.pathname).toBe('/');
      expect(target.searchParams.get('utm_source')).toBe('signature');
    }
  );

  it.each(['/jovies', '/jovie/about'])('leaves %s alone', async path => {
    const response = await unstable_getResponseFromNextConfig({
      url: `https://jov.ie${path}`,
      nextConfig: { redirects: nextConfig.redirects },
    });

    expect(getRedirectUrl(response)).toBeNull();
  });
});

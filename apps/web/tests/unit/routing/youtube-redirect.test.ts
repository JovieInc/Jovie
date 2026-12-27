import { prepareDestination } from 'next/dist/shared/lib/router/utils/prepare-destination';
import {
  getRedirectUrl,
  unstable_getResponseFromNextConfig,
} from 'next/experimental/testing/server';
import { describe, expect, it } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';

describe('retired YouTube workspace', () => {
  it.each(['', '/experiments'])(
    'sends legacy links ending in "%s" to Connections with their query intact',
    async suffix => {
      const { default: nextConfig } = await import('../../../next.config.js');
      const response = await unstable_getResponseFromNextConfig({
        url: `https://jov.ie${APP_ROUTES.YOUTUBE_REVIVAL}${suffix}?video=one&source=chat%26mail`,
        nextConfig: { redirects: nextConfig.redirects },
      });
      expect(response.status).toBe(307);
      const destination = new URL(getRedirectUrl(response) ?? '');
      expect(destination.origin).toBe('https://jov.ie');
      expect(destination.pathname).toBe(APP_ROUTES.SETTINGS_CONNECTORS);
      expect(destination.searchParams.get('video')).toBe('one');
      expect(destination.searchParams.get('source')).toBe('chat&mail');
    }
  );

  it('retains repeated video filters in the redirect query', async () => {
    const { default: nextConfig } = await import('../../../next.config.js');
    const redirects = await nextConfig.redirects();
    const rule = redirects.find(
      ({ source }: { source: string }) =>
        source === `${APP_ROUTES.YOUTUBE_REVIVAL}/:path*`
    );
    expect(rule?.destination).toBe(APP_ROUTES.SETTINGS_CONNECTORS);
    const { parsedDestination } = prepareDestination({
      appendParamsToQuery: false,
      destination: rule.destination,
      params: {},
      query: { video: ['one', 'two'] },
    });
    expect(parsedDestination.query.video).toEqual(['one', 'two']);
  });

  it('does not match similarly named routes', async () => {
    const { default: nextConfig } = await import('../../../next.config.js');
    const response = await unstable_getResponseFromNextConfig({
      url: `https://jov.ie${APP_ROUTES.YOUTUBE_REVIVAL}-foo`,
      nextConfig: { redirects: nextConfig.redirects },
    });
    expect(getRedirectUrl(response)).toBeNull();
  });
});

/**
 * Bot Detection Tests
 * Tests for bot detection and anti-cloaking utilities
 */

import { NextRequest } from 'next/server';
import { describe, expect, it, vi } from 'vitest';
import {
  IN_APP_BROWSERS,
  META_CRAWLERS,
} from '../../fixtures/meta-user-agents';

vi.mock('@sentry/nextjs', () => ({
  addBreadcrumb: vi.fn(),
  metrics: { count: vi.fn() },
}));

import {
  createBotResponse,
  detectBot,
  getBotSafeHeaders,
} from '@/lib/utils/bot-detection';

// Helper to create mock NextRequest
function createMockRequest(
  userAgent: string,
  options: { url?: string; headers?: Record<string, string> } = {}
): NextRequest {
  const headers = new Headers({
    'user-agent': userAgent,
    ...options.headers,
  });

  return {
    headers: {
      get: (name: string) => headers.get(name),
    },
    nextUrl: {
      pathname: options.url || '/api/test',
    },
    method: 'GET',
  } as unknown as NextRequest;
}

describe('Bot Detection', () => {
  describe('detectBot', () => {
    describe('Meta crawlers', () => {
      it('should detect Facebook external hit', () => {
        const request = createMockRequest(
          'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)'
        );

        const result = detectBot(request);

        expect(result.isBot).toBe(true);
        expect(result.isMeta).toBe(true);
        expect(result.reason).toContain('Meta');
      });

      it('should detect Facebot', () => {
        const request = createMockRequest('Facebot');

        const result = detectBot(request);

        expect(result.isBot).toBe(true);
        expect(result.isMeta).toBe(true);
      });

      it('should detect Instagram crawler', () => {
        const request = createMockRequest('Instagram 123.0');

        const result = detectBot(request);

        expect(result.isBot).toBe(true);
        expect(result.isMeta).toBe(true);
      });

      it('should detect WhatsApp crawler', () => {
        const request = createMockRequest('WhatsApp/2.0');

        const result = detectBot(request);

        expect(result.isBot).toBe(true);
        expect(result.isMeta).toBe(true);
      });
    });

    describe('Meta in-app browsers', () => {
      const instagram =
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 Instagram 360.0.0.30.85 (iPhone15,2; iOS 18_1; en_US)';

      it('counts a fan inside Instagram as a person', () => {
        const result = detectBot(createMockRequest(instagram), '/api/track');

        expect(result.isBot).toBe(false);
        expect(result.isMeta).toBe(true);
        expect(result.shouldBlock).toBe(false);
      });

      it('does not newly drop that fan for a cloud network', () => {
        const request = createMockRequest(instagram, {
          headers: { 'x-vercel-ip-asn': '8075' },
        });

        expect(detectBot(request, '/s/abc').isBot).toBe(false);
      });

      it.each(IN_APP_BROWSERS)(
        'lets a fan inside %s open a sensitive link',
        (_, userAgent) => {
          const request = createMockRequest(userAgent);

          expect(detectBot(request, '/api/link/abc').shouldBlock).toBe(false);
          expect(detectBot(request, '/api/sign/abc').shouldBlock).toBe(false);
        }
      );

      it.each(META_CRAWLERS)(
        'still refuses %s a sensitive link',
        (_, userAgent) => {
          const request = createMockRequest(userAgent);

          expect(detectBot(request, '/api/link/abc').shouldBlock).toBe(true);
          expect(detectBot(request, '/api/sign/abc').shouldBlock).toBe(true);
        }
      );

      it('still treats a Meta fetcher posing as a browser as a crawler', () => {
        const request = createMockRequest(
          `${instagram} facebookexternalhit/1.1`
        );

        expect(detectBot(request).isBot).toBe(true);
      });
    });

    describe('Automated browsers', () => {
      it.each([
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/143.0.0.0 Safari/537.36',
        'Jovie-SyntheticMonitoring/1.0 (Playwright)',
        'Mozilla/5.0 (compatible; GPTBot/1.2)',
      ])('marks %s as a bot and never blocks it', userAgent => {
        const result = detectBot(
          createMockRequest(userAgent),
          '/api/link/abc123'
        );

        expect(result.isBot).toBe(true);
        expect(result.reason).toBe('automated_browser');
        expect(result.shouldBlock).toBe(false);
      });
    });

    describe('Other crawlers', () => {
      it('should detect Googlebot', () => {
        const request = createMockRequest(
          'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'
        );

        const result = detectBot(request);

        expect(result.isBot).toBe(true);
        expect(result.isMeta).toBe(false);
        expect(result.reason).toContain('crawler');
      });

      it('should detect Bingbot', () => {
        const request = createMockRequest(
          'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)'
        );

        const result = detectBot(request);

        expect(result.isBot).toBe(true);
        expect(result.isMeta).toBe(false);
      });

      it('should detect Twitter bot', () => {
        const request = createMockRequest('Twitterbot/1.0');

        const result = detectBot(request);

        expect(result.isBot).toBe(true);
      });

      it('should detect Discord bot', () => {
        const request = createMockRequest('Discordbot/2.0');

        const result = detectBot(request);

        expect(result.isBot).toBe(true);
      });

      it('should detect LinkedIn bot', () => {
        const request = createMockRequest('LinkedInBot/1.0');

        const result = detectBot(request);

        expect(result.isBot).toBe(true);
      });
    });

    describe('Regular browsers', () => {
      it('should not flag Chrome browser', () => {
        const request = createMockRequest(
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        );

        const result = detectBot(request);

        expect(result.isBot).toBe(false);
        expect(result.isMeta).toBe(false);
      });

      it('should not flag Safari browser', () => {
        const request = createMockRequest(
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15'
        );

        const result = detectBot(request);

        expect(result.isBot).toBe(false);
      });

      it('should not flag Firefox browser', () => {
        const request = createMockRequest(
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:120.0) Gecko/20100101 Firefox/120.0'
        );

        const result = detectBot(request);

        expect(result.isBot).toBe(false);
      });

      it('should not flag mobile browsers', () => {
        const request = createMockRequest(
          'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
        );

        const result = detectBot(request);

        expect(result.isBot).toBe(false);
      });
    });

    describe('Blocking behavior', () => {
      it('should block Meta crawlers on /api/link/ endpoints', () => {
        const request = createMockRequest('facebookexternalhit/1.1');

        const result = detectBot(request, '/api/link/abc123');

        expect(result.shouldBlock).toBe(true);
      });

      it('should block Meta crawlers on /api/sign/ endpoints', () => {
        const request = createMockRequest('facebookexternalhit/1.1');

        const result = detectBot(request, '/api/sign/generate');

        expect(result.shouldBlock).toBe(true);
      });

      it('should not block Meta crawlers on other endpoints', () => {
        const request = createMockRequest('facebookexternalhit/1.1');

        const result = detectBot(request, '/api/profile');

        expect(result.shouldBlock).toBe(false);
      });

      it('should never block non-Meta crawlers', () => {
        const request = createMockRequest('Googlebot/2.1');

        const result = detectBot(request, '/api/link/abc123');

        expect(result.shouldBlock).toBe(false);
      });
    });

    it('should include user agent in result', () => {
      const userAgent = 'Test User Agent';
      const request = createMockRequest(userAgent);

      const result = detectBot(request);

      expect(result.userAgent).toBe(userAgent);
    });

    it('should prefer an overridden user agent when provided', () => {
      const request = createMockRequest('Header User Agent');

      const result = detectBot(request, undefined, {
        userAgent: 'Override User Agent',
      });

      expect(result.userAgent).toBe('Override User Agent');
    });

    it('should handle empty user agent', () => {
      const request = createMockRequest('');

      const result = detectBot(request);

      expect(result.isBot).toBe(false);
      expect(result.userAgent).toBe('');
    });

    describe('datacenter ASN detection', () => {
      const chromeUserAgent =
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

      it('should flag Azure datacenter ASN with a normal browser UA', () => {
        const request = createMockRequest(chromeUserAgent, {
          headers: { 'x-vercel-ip-asn': '8075' },
        });

        const result = detectBot(request);

        expect(result.isBot).toBe(true);
        expect(result.reason).toBe('datacenter_asn');
        expect(result.asn).toBe(8075);
        expect(result.shouldBlock).toBe(false);
      });

      it('should flag AWS datacenter ASN from Cloudflare header', () => {
        const request = createMockRequest(chromeUserAgent, {
          headers: { 'cf-ip-asn': '16509' },
        });

        const result = detectBot(request);

        expect(result.isBot).toBe(true);
        expect(result.reason).toBe('datacenter_asn');
        expect(result.asn).toBe(16509);
      });

      it('should not flag residential ASN', () => {
        const request = createMockRequest(chromeUserAgent, {
          headers: { 'x-vercel-ip-asn': '7018' },
        });

        const result = detectBot(request);

        expect(result.isBot).toBe(false);
        expect(result.asn).toBe(7018);
      });
    });

    describe('high-velocity zero-click heuristic', () => {
      const chromeUserAgent =
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

      it('should flag members with high visits and zero conversions', () => {
        const request = createMockRequest(chromeUserAgent);

        const result = detectBot(request, '/api/audience/visit', {
          memberVisits: 40,
          memberConversions: 0,
        });

        expect(result.isBot).toBe(true);
        expect(result.reason).toBe('high_velocity_zero_click');
      });

      it('should not flag members below the visit threshold', () => {
        const request = createMockRequest(chromeUserAgent);

        const result = detectBot(request, '/api/audience/visit', {
          memberVisits: 39,
          memberConversions: 0,
        });

        expect(result.isBot).toBe(false);
      });

      it('should not flag members with conversions', () => {
        const request = createMockRequest(chromeUserAgent);

        const result = detectBot(request, '/api/audience/visit', {
          memberVisits: 40,
          memberConversions: 1,
        });

        expect(result.isBot).toBe(false);
      });
    });
  });

  describe('createBotResponse', () => {
    it('should return 204 response by default', () => {
      const response = createBotResponse();

      expect(response.status).toBe(204);
    });

    it('should return 404 response when specified', () => {
      const response = createBotResponse(404);

      expect(response.status).toBe(404);
    });

    it('should include cache control headers', () => {
      const response = createBotResponse();

      expect(response.headers.get('Cache-Control')).toBe(
        'no-cache, no-store, must-revalidate'
      );
      expect(response.headers.get('Pragma')).toBe('no-cache');
      expect(response.headers.get('Expires')).toBe('0');
    });
  });

  describe('getBotSafeHeaders', () => {
    it('should return base headers for non-bots', () => {
      const headers = getBotSafeHeaders(false);

      expect(headers['Cache-Control']).toBe(
        'no-cache, no-store, must-revalidate'
      );
      expect(headers['Pragma']).toBe('no-cache');
      expect(headers['Expires']).toBe('0');
      expect(headers['X-Robots-Tag']).toBe(
        'noindex, nofollow, nosnippet, noarchive'
      );
    });

    it('should add referrer policy for bots', () => {
      const headers = getBotSafeHeaders(true);

      expect(headers['Referrer-Policy']).toBe('no-referrer');
    });

    it('should not include referrer policy for non-bots', () => {
      const headers = getBotSafeHeaders(false);

      expect(headers['Referrer-Policy']).toBeUndefined();
    });
  });
});

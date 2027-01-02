import { describe, expect, it } from 'vitest';
import {
  filterMarketingHeadingRoutesByResponseContentType,
  isHtmlDocumentContentType,
  isNonHtmlDocumentFeedContentType,
} from '../../e2e/utils/marketing-heading-html-routes';

describe('isHtmlDocumentContentType', () => {
  it('accepts HTML media types only', () => {
    expect(isHtmlDocumentContentType('text/html; charset=utf-8')).toBe(true);
    expect(isHtmlDocumentContentType('application/xhtml+xml')).toBe(true);
    expect(isHtmlDocumentContentType('application/json')).toBe(false);
    expect(isHtmlDocumentContentType('application/feed+json')).toBe(false);
    expect(isHtmlDocumentContentType(null)).toBe(false);
  });
});

describe('isNonHtmlDocumentFeedContentType', () => {
  it('recognizes JSON and XML feed media types', () => {
    expect(isNonHtmlDocumentFeedContentType('application/feed+json')).toBe(
      true
    );
    expect(isNonHtmlDocumentFeedContentType('application/json')).toBe(true);
    expect(isNonHtmlDocumentFeedContentType('text/html')).toBe(false);
  });
});

describe('filterMarketingHeadingRoutesByResponseContentType', () => {
  it('drops non-HTML responses and keeps every HTML route', async () => {
    const routes = [
      '/',
      '/pricing',
      '/changelog',
      '/changelog/26.4.217',
      '/changelog/feed.json',
      '/changelog/whats-new.json',
      '/engineering/feed.json',
    ];
    const types: Record<string, string> = {
      '/': 'text/html; charset=utf-8',
      '/pricing': 'text/html; charset=utf-8',
      '/changelog': 'text/html; charset=utf-8',
      '/changelog/26.4.217': 'text/html; charset=utf-8',
      '/changelog/feed.json': 'application/json; charset=utf-8',
      '/changelog/whats-new.json': 'application/json',
      '/engineering/feed.json': 'application/json',
    };
    const filtered = await filterMarketingHeadingRoutesByResponseContentType(
      routes,
      async path => types[path] ?? null
    );
    expect(filtered).toEqual([
      '/',
      '/changelog',
      '/changelog/26.4.217',
      '/pricing',
    ]);
    const htmlRoutes = routes.filter(r =>
      isHtmlDocumentContentType(types[r] ?? null)
    );
    expect(filtered).toEqual(htmlRoutes.sort());
  });

  it('throws when a marketing HTML route returns a non-feed content type', async () => {
    await expect(
      filterMarketingHeadingRoutesByResponseContentType(
        ['/pricing'],
        async () => 'application/pdf'
      )
    ).rejects.toThrow(/expected text\/html/);
  });

  it('throws when the probe omits Content-Type', async () => {
    await expect(
      filterMarketingHeadingRoutesByResponseContentType(
        ['/pricing'],
        async () => null
      )
    ).rejects.toThrow(/missing Content-Type/);
  });
});

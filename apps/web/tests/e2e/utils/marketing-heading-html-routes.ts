import { mapWithConcurrency } from './marketing-heading-matrix-routes';

export function isHtmlDocumentContentType(
  contentType: string | null | undefined
): boolean {
  if (!contentType?.trim()) return false;
  const media = contentType.split(';', 1)[0]?.trim().toLowerCase() ?? '';
  return media === 'text/html' || media === 'application/xhtml+xml';
}

/** Machine-readable feeds and index files are not painted as HTML documents. */
export function isNonHtmlDocumentFeedContentType(
  contentType: string | null | undefined
): boolean {
  if (!contentType?.trim()) return false;
  const media = contentType.split(';', 1)[0]?.trim().toLowerCase() ?? '';
  return (
    media === 'application/json' ||
    media === 'application/feed+json' ||
    media === 'application/atom+xml' ||
    media === 'application/rss+xml' ||
    media === 'application/xml' ||
    media === 'text/xml'
  );
}

export type MarketingHeadingRouteContentTypeProbe = (
  pathname: string
) => Promise<string | null>;

/** Default probe for CI and local matrix runs (BASE_URL must serve the built app). */
export async function defaultMarketingHeadingContentTypeProbe(
  baseUrl: string,
  pathname: string
): Promise<string | null> {
  const url = new URL(pathname, baseUrl);
  let response = await fetch(url, { method: 'HEAD', redirect: 'follow' });
  if (response.status === 405 || response.status === 501) {
    response = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      headers: { Range: 'bytes=0-0' },
    });
  }
  if (!response.ok) {
    throw new Error(
      `marketing heading matrix route ${pathname}: HTTP ${response.status} on content-type probe`
    );
  }
  return response.headers.get('content-type');
}

/**
 * Keeps routes the app serves as HTML documents. JSON/XML feeds stay in the
 * sitemap cache but drop out of the painted heading matrix.
 */
export async function filterMarketingHeadingRoutesByResponseContentType(
  routes: readonly string[],
  probe: MarketingHeadingRouteContentTypeProbe,
  concurrency = 8
): Promise<string[]> {
  const results = await mapWithConcurrency(routes, concurrency, async route => {
    const contentType = await probe(route);
    if (contentType == null) {
      throw new Error(
        `marketing heading matrix route ${route}: missing Content-Type on HTML probe`
      );
    }
    if (isHtmlDocumentContentType(contentType)) return route;
    if (isNonHtmlDocumentFeedContentType(contentType)) return null;
    throw new Error(
      `marketing heading matrix route ${route}: expected text/html, got ${contentType}`
    );
  });
  return results.filter((route): route is string => route != null).sort();
}

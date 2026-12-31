import { mapWithConcurrency } from './marketing-heading-matrix-routes';

export function isHtmlDocumentContentType(
  contentType: string | null | undefined
): boolean {
  if (!contentType?.trim()) return false;
  const media = contentType.split(';', 1)[0]?.trim().toLowerCase() ?? '';
  return media === 'text/html' || media === 'application/xhtml+xml';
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
  if (!response.ok) return null;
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
    return isHtmlDocumentContentType(contentType) ? route : null;
  });
  return results.filter((route): route is string => route != null).sort();
}

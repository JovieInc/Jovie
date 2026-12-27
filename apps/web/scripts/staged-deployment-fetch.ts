import {
  BYPASS_HEADER,
  isExactVercelDeploymentUrl,
} from './vercel-protected-origin.cjs';

const MAX_REDIRECTS = 5;

/**
 * Lets a canary read one exact deployment before it takes the live address.
 * The access secret goes to that deployment's own origin and nowhere else, so
 * redirects are followed here: a followed one inside `fetch` would carry the
 * header to the next host. Any other base URL gets the plain `fetch`.
 */
export function stagedDeploymentFetch(
  baseUrl: string,
  bypassSecret: string | undefined,
  fetchImpl: typeof fetch = fetch
): typeof fetch {
  const { origin } = new URL(baseUrl);
  if (!bypassSecret || !isExactVercelDeploymentUrl(origin)) return fetchImpl;
  return async (input, init = {}) => {
    let url = new URL(input instanceof Request ? input.url : String(input));
    for (let hop = 0; ; hop += 1) {
      const headers = new Headers(init.headers);
      if (url.origin === origin) {
        headers.set(BYPASS_HEADER, bypassSecret);
      }
      const response = await fetchImpl(url, {
        ...init,
        headers,
        redirect: 'manual',
      });
      const location = response.headers.get('location');
      const redirected = response.status >= 300 && response.status < 400;
      if (init.redirect === 'manual' || !redirected || !location) {
        return response;
      }
      if (hop >= MAX_REDIRECTS) throw new Error('Too many redirects');
      url = new URL(location, url);
    }
  };
}

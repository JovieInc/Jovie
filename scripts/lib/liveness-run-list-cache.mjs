// api-budget: github-actions-token 0/hr - additional requests; revalidates existing liveness reads on their current cadence.
import {
  cacheable,
  cacheKey,
  FileResponseCache,
  toCached,
} from '../../packages/api-client/cache.ts';

/**
 * Revalidate public workflow run lists without changing the observer's
 * timeout, retry, or quota classification. The workflow supplies a stable
 * repository identity for its rotating Actions token.
 */
export function cacheLivenessRunLists(fetchImpl, env, apiUrl) {
  const { JOVIE_API_STATE_DIR: root, GITHUB_REPOSITORY: repository } = env;
  if (!root || !repository) return fetchImpl;
  const prefix = `${apiUrl}/repos/${repository}/actions/workflows/`;
  const cache = new FileResponseCache(root, 'github');

  return async (input, init) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    if (
      !url.startsWith(prefix) ||
      !/^[^/?]+\/runs\?/.test(url.slice(prefix.length))
    )
      return fetchImpl(input, init);

    const headers = new Headers(init?.headers);
    const authorization = headers.get('authorization');
    if (authorization && authorization !== `Bearer ${env.GH_TOKEN}`)
      return fetchImpl(url, init);
    const key = cacheKey([
      url,
      headers.get('accept') ?? '',
      authorization ? 'actions-token' : 'public',
    ]);
    const cached = await cache.get(key);
    if (cached?.etag) headers.set('if-none-match', cached.etag);
    const response = await fetchImpl(url, { ...init, headers });
    if (response.status === 304 && cached?.etag) {
      await cache.set(key, { ...cached, storedAt: Date.now() });
      return new Response(cached.body, cached);
    }
    if (response.status === 200 && response.headers.get('etag')) {
      const body = await response
        .clone()
        .text()
        .catch(() => null);
      if (body !== null && cacheable(response.status, response.headers, body))
        await cache.set(
          key,
          toCached(response.status, response.headers, body, Date.now())
        );
    }
    return response;
  };
}

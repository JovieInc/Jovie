export const BLOG_ARTICLE_CAPTURE_ROUTE = '/blog/the-friday-problem';

export async function navigateBlogArticleCapture(page, expected, timeout) {
  const response = await page.goto(expected.href, {
    waitUntil: 'domcontentloaded',
    timeout,
  });
  if (page.url() !== expected.href)
    throw new Error(`Blog article capture redirected to ${page.url()}`);

  const heading = page.getByTestId('blog-post-page');
  await heading.waitFor({ state: 'visible', timeout });
  await page
    .locator('main article')
    .filter({ has: heading })
    .getByRole('region', { name: 'Article content', exact: true })
    .waitFor({ state: 'visible', timeout });
  return response;
}

// CI serves this static article without the profile database. Its Next Link
// warms the author's route before any interaction. A click also sends _rsc,
// but only a speculative request carries Next-Router-Prefetch.
export function blogAuthorPrefetch(page, route, baseUrl) {
  const pending = new Set();
  return {
    record(response) {
      if (route !== BLOG_ARTICLE_CAPTURE_ROUTE || response.status() !== 503)
        return false;
      try {
        const article = new URL(route, baseUrl);
        const url = new URL(response.url());
        const request = response.request();
        const headers = request.headers();
        if (
          !['localhost', '127.0.0.1', '[::1]'].includes(article.hostname) ||
          url.origin !== article.origin ||
          url.pathname !== '/tim' ||
          !url.searchParams.has('_rsc') ||
          request.method() !== 'GET' ||
          request.resourceType() !== 'fetch' ||
          request.isNavigationRequest() ||
          request.redirectedFrom() ||
          request.frame() !== page.mainFrame() ||
          page.url() !== article.href ||
          headers.rsc !== '1' ||
          headers['next-router-prefetch'] !== '1'
        )
          return false;
        pending.add(response.url());
        return true;
      } catch {
        // Without an attributable request, keep the response blocking.
        return false;
      }
    },
    // Chromium reports the same network failure on the console. Pair it
    // once, with its full URL (including the RSC cache key), on this page.
    consumeConsoleError(message) {
      return (
        pending.size > 0 &&
        /^Failed to load resource: the server responded with a status of 503(?: \(Service Unavailable\))?$/.test(
          message.text()
        ) &&
        pending.delete(message.location()?.url)
      );
    },
  };
}

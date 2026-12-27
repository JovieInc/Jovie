import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  blogAuthorPrefetch,
  navigateBlogArticleCapture,
} from '../../../.github/scripts/pr-visual-blog-article-capture.mjs';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';

describe('blog article capture routing', () => {
  for (const file of [
    'apps/web/app/(marketing)/blog/[slug]/loading.tsx',
    'apps/web/app/(marketing)/blog/components/BlogArticleFrame.tsx',
    'apps/web/components/organisms/BlogPostPage.tsx',
  ]) {
    it(`captures the served blog article for ${file}`, () => {
      assert.deepEqual(routeChangedFiles([file], { fallback: false }), {
        shouldReview: true,
        routes: ['/blog/the-friday-problem'],
        reason: 'ui-change',
        review_status: 'advisory',
      });
    });
  }

  it('captures both settled and loading layouts for the route repair', () => {
    assert.deepEqual(
      routeChangedFiles(
        [
          'apps/web/app/(marketing)/blog/[slug]/loading.tsx',
          'apps/web/components/organisms/BlogPostPage.states.stories.tsx',
        ],
        { fallback: false }
      ),
      {
        shouldReview: true,
        routes: [
          '/blog/the-friday-problem',
          '/iframe.html?id=organisms-blogpostpage-states--loading&viewMode=story',
        ],
        reason: 'ui-change',
        review_status: 'advisory',
      }
    );
  });

  it('checks the exact URL and visible article without requiring network idle', async () => {
    const expected = new URL('http://127.0.0.1:3100/blog/the-friday-problem');
    const waits = [];
    const visible = name => ({
      async waitFor(options) {
        waits.push([name, options]);
      },
    });
    const heading = visible('heading');
    const body = visible('article');
    const response = { status: () => 200 };
    const page = {
      async goto(url, options) {
        assert.equal(url, expected.href);
        assert.deepEqual(options, {
          waitUntil: 'domcontentloaded',
          timeout: 8,
        });
        return response;
      },
      url: () => expected.href,
      getByTestId(id) {
        assert.equal(id, 'blog-post-page');
        return heading;
      },
      locator(selector) {
        assert.equal(selector, 'main article');
        return {
          filter(options) {
            assert.deepEqual(options, { has: heading });
            return {
              getByRole(role, criteria) {
                assert.equal(role, 'region');
                assert.deepEqual(criteria, {
                  name: 'Article content',
                  exact: true,
                });
                return body;
              },
            };
          },
        };
      },
    };
    assert.equal(await navigateBlogArticleCapture(page, expected, 8), response);
    assert.deepEqual(waits, [
      ['heading', { state: 'visible', timeout: 8 }],
      ['article', { state: 'visible', timeout: 8 }],
    ]);
    await assert.rejects(
      navigateBlogArticleCapture(
        { ...page, url: () => 'http://127.0.0.1:3100/blog' },
        expected,
        8
      ),
      /Blog article capture redirected/
    );
  });
});

describe('blog article author prefetch', () => {
  const base = 'http://127.0.0.1:3100';
  const article = '/blog/the-friday-problem';
  const author = '/tim?_rsc=fixture';
  const frame = {};
  const page = { mainFrame: () => frame, url: () => base + article };
  const prefetch = () => blogAuthorPrefetch(page, article, base);
  const response = (path = author, overrides = {}) => ({
    url: () => new URL(path, base).href,
    status: () => 503,
    request: () => ({
      method: () => 'GET',
      resourceType: () => 'fetch',
      isNavigationRequest: () => false,
      redirectedFrom: () => null,
      frame: () => frame,
      headers: () => ({ rsc: '1', 'next-router-prefetch': '1' }),
      ...overrides,
    }),
  });
  const message = (path = author) => ({
    text: () =>
      'Failed to load resource: the server responded with a status of 503 (Service Unavailable)',
    location: () => ({ url: base + path }),
  });

  it('pairs only the speculative author 503 with its own browser error', () => {
    const observer = prefetch();
    assert.equal(observer.consumeConsoleError(message()), false);
    assert.equal(observer.record(response()), true);
    assert.equal(
      observer.consumeConsoleError(message('/tim?_rsc=clicked')),
      false
    );
    assert.equal(
      observer.consumeConsoleError({
        ...message(),
        text: () => 'Uncaught TypeError',
      }),
      false
    );
    assert.equal(observer.consumeConsoleError(message()), true);
    assert.equal(observer.consumeConsoleError(message()), false);
  });

  it('keeps a clicked author link blocking, including client navigation with _rsc', () => {
    const observer = prefetch();
    assert.equal(
      observer.record(response(author, { headers: () => ({ rsc: '1' }) })),
      false
    );
    assert.equal(
      observer.record(
        response('/tim', {
          resourceType: () => 'document',
          isNavigationRequest: () => true,
        })
      ),
      false
    );
    assert.equal(observer.consumeConsoleError(message()), false);
  });

  it('keeps the document, same-route data, assets and unattributed failures blocking', () => {
    const observer = prefetch();
    for (const path of [
      article,
      article + '?_rsc=data',
      '/_next/static/article.js',
      '/api/data?_rsc=id',
      'https://other.example' + author,
    ]) {
      assert.equal(observer.record(response(path)), false, path);
    }
    assert.equal(
      observer.record(response(author, { frame: () => ({}) })),
      false
    );
    assert.equal(
      observer.record(response(author, { redirectedFrom: () => ({}) })),
      false
    );
    assert.equal(
      observer.record(response(author, { resourceType: () => 'image' })),
      false
    );
    assert.equal(observer.record({ ...response(), status: () => 500 }), false);
    assert.equal(
      observer.record({ ...response(), request: () => null }),
      false
    );
    assert.equal(
      blogAuthorPrefetch(page, '/blog', base).record(response()),
      false
    );
  });
});

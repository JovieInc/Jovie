import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import {
  marketingSubjectCapture,
  resolveMarketingRoutePattern,
} from '../../../.github/scripts/pr-visual-marketing-landing-capture.mjs';

const REPO_ROOT = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..'
);

/**
 * Every marketing page certifies the route that actually serves it. `null` is a
 * fail-closed page: the route manifest binds it to `expected: 'not-found'`, so
 * no capture can open it and the lane reports unavailable instead.
 */
const SERVED_MARKETING_ROUTES = [
  ['apps/web/app/(marketing)/about/page.tsx', '/about'],
  ['apps/web/app/(marketing)/ai/page.tsx', '/ai'],
  [
    'apps/web/app/(marketing)/alternatives/[slug]/page.tsx',
    '/alternatives/linktree',
  ],
  ['apps/web/app/(marketing)/alternatives/page.tsx', '/alternatives'],
  ['apps/web/app/(marketing)/api-versioning/page.tsx', '/api-versioning'],
  [
    'apps/web/app/(marketing)/artist-notifications/page.tsx',
    '/artist-notifications',
  ],
  ['apps/web/app/(marketing)/artist-profile/page.tsx', '/artist-profiles'],
  ['apps/web/app/(marketing)/artist-profiles/page.tsx', '/artist-profiles'],
  ['apps/web/app/(marketing)/blog/[slug]/page.tsx', '/blog/the-friday-problem'],
  [
    'apps/web/app/(marketing)/blog/authors/[username]/page.tsx',
    '/blog/authors/tim',
  ],
  [
    'apps/web/app/(marketing)/blog/category/[slug]/page.tsx',
    '/blog/category/artist-management',
  ],
  ['apps/web/app/(marketing)/blog/page.tsx', '/blog'],
  ['apps/web/app/(marketing)/card/page.tsx', '/card'],
  [
    'apps/web/app/(marketing)/changelog/[version]/page.tsx',
    '/changelog/26.8.1',
  ],
  ['apps/web/app/(marketing)/changelog/page.tsx', '/changelog'],
  ['apps/web/app/(marketing)/cli/page.tsx', '/cli'],
  ['apps/web/app/(marketing)/compare/[slug]/page.tsx', '/compare/linktree'],
  ['apps/web/app/(marketing)/compare/page.tsx', '/compare'],
  ['apps/web/app/(marketing)/demo/video/page.tsx', '/product'],
  ['apps/web/app/(marketing)/demovideo/page.tsx', '/product'],
  ['apps/web/app/(marketing)/developers/agents/page.tsx', '/developers/agents'],
  ['apps/web/app/(marketing)/developers/page.tsx', '/developers'],
  ['apps/web/app/(marketing)/download/page.tsx', '/download'],
  ['apps/web/app/(marketing)/engineering/[slug]/page.tsx', null],
  ['apps/web/app/(marketing)/engineering/page.tsx', '/engineering'],
  ['apps/web/app/(marketing)/engineering/preview/[slug]/page.tsx', null],
  ['apps/web/app/(marketing)/engineering/preview/page.tsx', null],
  ['apps/web/app/(marketing)/instant-merch/page.tsx', '/instant-merch'],
  ['apps/web/app/(marketing)/integrations/page.tsx', '/integrations'],
  ['apps/web/app/(marketing)/launch/page.tsx', '/launch'],
  ['apps/web/app/(marketing)/new/page.tsx', '/'],
  ['apps/web/app/(marketing)/pay/page.tsx', '/pay'],
  ['apps/web/app/(marketing)/pricing/page.tsx', '/pricing'],
  [
    'apps/web/app/(marketing)/product/command-palette/page.tsx',
    '/product/command-palette',
  ],
  ['apps/web/app/(marketing)/product/dsp-links/page.tsx', '/product/dsp-links'],
  ['apps/web/app/(marketing)/product/isrc/page.tsx', '/product/isrc'],
  [
    'apps/web/app/(marketing)/product/link-analytics/page.tsx',
    '/product/link-analytics',
  ],
  ['apps/web/app/(marketing)/product/page.tsx', '/product'],
  ['apps/web/app/(marketing)/product/pre-save/page.tsx', '/product/pre-save'],
  [
    'apps/web/app/(marketing)/product/release-scheduling/page.tsx',
    '/product/release-scheduling',
  ],
  ['apps/web/app/(marketing)/product/utm-links/page.tsx', '/product/utm-links'],
  ['apps/web/app/(marketing)/proof/methodology/page.tsx', '/proof/methodology'],
  ['apps/web/app/(marketing)/renders/[state]/page.tsx', '/renders/catalog'],
  ['apps/web/app/(marketing)/renders/page.tsx', '/renders'],
  ['apps/web/app/(marketing)/smart-links/page.tsx', '/smart-links'],
  [
    'apps/web/app/(marketing)/solutions/[audience]/page.tsx',
    '/solutions/artists',
  ],
  ['apps/web/app/(marketing)/support/page.tsx', '/support'],
  ['apps/web/app/(marketing)/values/page.tsx', '/values'],
  ['apps/web/app/(marketing)/voice/page.tsx', '/'],
  [
    'apps/web/app/(marketing)/youtube-thumbnails/page.tsx',
    '/youtube-thumbnails',
  ],
];

/** @param {(name: string) => boolean} [predicate] */
function marketingFiles(predicate = () => true) {
  const found = [];
  const walk = relative => {
    for (const entry of readdirSync(join(REPO_ROOT, relative), {
      withFileTypes: true,
    })) {
      const child = `${relative}/${entry.name}`;
      if (entry.isDirectory()) walk(child);
      else if (predicate(entry.name)) found.push(child);
    }
  };
  walk('apps/web/app/(marketing)');
  return found.sort();
}

function marketingPageFiles() {
  return marketingFiles(name => name === 'page.tsx');
}

describe('marketing route capture derivation', () => {
  it('registers every marketing page in the served-route table', () => {
    const registered = new Set(SERVED_MARKETING_ROUTES.map(([file]) => file));
    assert.deepEqual(
      marketingPageFiles().filter(file => !registered.has(file)),
      [],
      'a new marketing page must register the route that serves it'
    );
  });

  for (const [file, route] of SERVED_MARKETING_ROUTES) {
    it(`captures ${file} on ${route ?? 'nothing (fail closed)'}`, () => {
      const result = routeChangedFiles([file], { fallback: false });
      if (route === null) {
        assert.deepEqual(result, {
          shouldReview: true,
          routes: [],
          reason: 'ui-change',
          review_status: 'unavailable',
          missingCoverage: [{ file, reason: 'unsupported-surface' }],
        });
        return;
      }
      assert.deepEqual(result, {
        shouldReview: true,
        routes: [route],
        reason: 'ui-change',
        review_status: 'advisory',
      });
    });
  }

  it('never certifies a marketing page with a homepage screenshot', () => {
    const homeCertified = SERVED_MARKETING_ROUTES.filter(
      ([, route]) => route === '/'
    ).map(([file]) => file);
    assert.deepEqual(homeCertified, [
      'apps/web/app/(marketing)/new/page.tsx',
      'apps/web/app/(marketing)/voice/page.tsx',
    ]);
  });

  it('captures redirect routes on the page they serve', () => {
    for (const [file, route] of [
      ['apps/web/app/(marketing)/artist-profile/page.tsx', '/artist-profiles'],
      ['apps/web/app/(marketing)/demo/video/page.tsx', '/product'],
      ['apps/web/app/(marketing)/demovideo/page.tsx', '/product'],
      ['apps/web/app/(marketing)/new/page.tsx', '/'],
      ['apps/web/app/(marketing)/voice/page.tsx', '/'],
    ]) {
      assert.deepEqual(routeChangedFiles([file], { fallback: false }).routes, [
        route,
      ]);
    }
  });

  it('seeds every dynamic marketing segment with a served page', () => {
    const manifestPaths = new Set(
      [
        ...readFileSync(
          join(REPO_ROOT, 'apps/web/data/marketing/routeManifest.ts'),
          'utf8'
        ).matchAll(/path: '([^']+)'/g),
      ].map(match => match[1])
    );
    const dynamicPages = SERVED_MARKETING_ROUTES.filter(
      ([file, route]) => route !== null && /\[[^/]+\]/.test(file)
    );
    assert.ok(dynamicPages.length >= 7);
    for (const [file, route] of dynamicPages) {
      const article = /^\/blog\/([^/]+)$/.exec(route);
      if (article) {
        assert.ok(
          existsSync(
            join(REPO_ROOT, 'apps/web/content/blog', `${article[1]}.md`)
          ),
          `${file} must seed a real article, got ${route}`
        );
        continue;
      }
      assert.ok(
        manifestPaths.has(route),
        `${file} must seed a routeManifest healthCheck path, got ${route}`
      );
    }
  });

  it('fails closed on a dynamic segment with no capture seed', () => {
    assert.deepEqual(resolveMarketingRoutePattern('/campaigns/[slug]'), {
      unsupported: 'no-capture-seed',
    });
    assert.deepEqual(resolveMarketingRoutePattern('/campaigns'), {
      route: '/campaigns',
    });
    assert.equal(resolveMarketingRoutePattern('/'), null);
  });

  it('fails closed on the manifest routes bound to not-found', () => {
    for (const pattern of [
      '/engineering/[slug]',
      '/engineering/preview',
      '/engineering/preview/[slug]',
    ]) {
      assert.deepEqual(resolveMarketingRoutePattern(pattern), {
        unsupported: 'not-found-per-route-manifest',
      });
    }
  });

  it('never certifies a marketing file with a profile capture', () => {
    for (const file of marketingFiles(name =>
      /\.(m?[jt]sx?|css)$/.test(name)
    )) {
      const captured = routeChangedFiles([file]).routes;
      assert.deepEqual(
        captured.filter(route => route.includes('showcase/public-profile')),
        [],
        `${file} is a marketing surface, not a profile`
      );
    }
  });

  it('leaves marketing chrome without an owning page on the shared fallback', () => {
    for (const file of [
      'apps/web/app/(marketing)/layout.tsx',
      'apps/web/app/(marketing)/error.tsx',
      'apps/web/app/(marketing)/not-found.tsx',
    ]) {
      assert.equal(marketingSubjectCapture(file), null);
      assert.deepEqual(routeChangedFiles([file]).routes, ['/']);
    }
  });

  it('resolves component files to the page that renders them', () => {
    for (const [file, route] of [
      ['apps/web/app/(marketing)/support/SupportContent.tsx', '/support'],
      ['apps/web/app/(marketing)/support/loading.tsx', '/support'],
      ['apps/web/app/(marketing)/pricing/loading.tsx', '/pricing'],
      [
        'apps/web/app/(marketing)/smart-links/SmartLinksDemo.tsx',
        '/smart-links',
      ],
      [
        'apps/web/app/(marketing)/engineering/feed.xml/route.ts',
        '/engineering',
      ],
      [
        'apps/web/app/(marketing)/renders/[state]/MarketingStateRenderClient.tsx',
        '/renders/catalog',
      ],
    ]) {
      assert.deepEqual(routeChangedFiles([file], { fallback: false }).routes, [
        route,
      ]);
    }
  });
});

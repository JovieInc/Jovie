import { describe, expect, it } from 'vitest';
import { MARKETING_ROUTE_MANIFEST } from '@/data/marketing/routeManifest';
import {
  certifySweep,
  siblingPathMatcher,
  sweepTargets,
} from './seo-certify-sweep';
import {
  collectSitemapInventoryViolations,
  getExactPublishedMarketingPaths,
  latestContentRevision,
  publicationManifest,
  SITEMAP_PUBLISHED_LEGAL_PATHS,
  SITEMAP_PUBLISHED_MACHINE_PATHS,
  SITEMAP_PUBLISHED_STANDALONE_PATHS,
  type SitemapManifestRoute,
  toContentRevisionDate,
} from './sitemap-publication';

describe('toContentRevisionDate', () => {
  it('copies a Date without sharing the instance', () => {
    const input = new Date('2026-04-15T00:00:00.000Z');
    const copy = toContentRevisionDate(input);

    expect(copy).toBeInstanceOf(Date);
    expect(copy).not.toBe(input);
    expect(copy?.toISOString()).toBe('2026-04-15T00:00:00.000Z');
    copy?.setUTCDate(20);
    expect(input.toISOString()).toBe('2026-04-15T00:00:00.000Z');
  });

  it('parses strings and drops values that are not dates', () => {
    expect(
      toContentRevisionDate('2026-04-15T00:00:00.000Z')?.toISOString()
    ).toBe('2026-04-15T00:00:00.000Z');
    expect(toContentRevisionDate('not-a-date')).toBeUndefined();
    expect(toContentRevisionDate(null)).toBeUndefined();
    expect(toContentRevisionDate('')).toBeUndefined();
  });

  it('picks the latest revision across mixed inputs', () => {
    const latest = latestContentRevision(
      '2026-01-01T00:00:00.000Z',
      new Date('2026-06-01T00:00:00.000Z'),
      null
    );
    expect(latest?.toISOString()).toBe('2026-06-01T00:00:00.000Z');
  });
});

describe('investor surfaces in the sitemap', () => {
  const INVESTOR_PATH = /^\/(?:investors|pitch|investor-portal)(?:\/|$)/u;

  it('publishes no investor, pitch or portal path', () => {
    const published = [
      ...getExactPublishedMarketingPaths(),
      ...SITEMAP_PUBLISHED_LEGAL_PATHS,
      ...SITEMAP_PUBLISHED_MACHINE_PATHS,
      ...SITEMAP_PUBLISHED_STANDALONE_PATHS,
    ];

    expect(published.length).toBeGreaterThan(0);
    expect(published.filter(path => INVESTOR_PATH.test(path))).toEqual([]);
    expect(SITEMAP_PUBLISHED_STANDALONE_PATHS).toContain('/brand');
  });

  it('keeps no investor route in the marketing manifest at all', () => {
    expect(
      MARKETING_ROUTE_MANIFEST.filter(entry => INVESTOR_PATH.test(entry.url))
    ).toEqual([]);
  });
});

describe('sitemap publication inventory fixtures (JOV-6263)', () => {
  const generatedAt = new Date('2026-09-16T20:30:02.784Z');
  const manifest: SitemapManifestRoute[] = [
    { url: '/smart-links', status: 'active', recipeId: 'feature' },
    { url: '/artist-profiles', status: 'active', recipeId: 'artist-lp' },
  ];
  const hubs = [
    { url: 'https://jov.ie/artist-profiles' },
    { url: 'https://jov.ie/smart-links' },
  ];

  it('flags an omitted commercial page, QA identity, and request-time lastmod', () => {
    expect(
      collectSitemapInventoryViolations(hubs.slice(0, 1), { manifest })
    ).toContain('omitted commercial page: /smart-links');
    expect(
      collectSitemapInventoryViolations(
        [...hubs, { url: 'https://jov.ie/tmoc0g1x9dwmk71' }],
        { manifest }
      )
    ).toContain('QA identity included: /tmoc0g1x9dwmk71');
    expect(
      collectSitemapInventoryViolations(
        [...hubs, { url: 'https://jov.ie/tmoc0g1x9dwmk71/nested' }],
        { manifest }
      )
    ).toContain('QA identity included: /tmoc0g1x9dwmk71/nested');
    expect(
      collectSitemapInventoryViolations(
        [{ ...hubs[0], lastModified: generatedAt }, hubs[1]],
        { generatedAt, manifest }
      )
    ).toContain('request-time lastmod on unchanged page: /artist-profiles');
  });

  it('flags gone and alias public roots if they leak into the sitemap', () => {
    expect(
      collectSitemapInventoryViolations(
        [
          { url: 'https://jov.ie/artist-profiles' },
          { url: 'https://jov.ie/smart-links' },
          { url: 'https://jov.ie/music' },
          { url: 'https://jov.ie/privacy' },
        ],
        { manifest }
      )
    ).toEqual(
      expect.arrayContaining([
        'non-indexable public url: /music',
        'non-indexable public url: /privacy',
      ])
    );
  });

  it('rejects non-canonical origins and malformed sitemap URLs', () => {
    const invalidUrls = [
      '/artist-profiles',
      'not a URL',
      'http://jov.ie/artist-profiles',
      'https://jov.ievil/artist-profiles',
      'https://user@jov.ie/artist-profiles',
      'https://jov.ie:8443/artist-profiles',
      'https://jov.ie:443/artist-profiles',
      'https://jov.ie/artist-profiles?source=test',
      'https://jov.ie/artist-profiles#section',
    ];

    const violations = collectSitemapInventoryViolations(
      invalidUrls.map(url => ({ url })),
      { manifest: [] }
    );

    for (const url of invalidUrls) {
      expect(violations).toContain(`non-canonical url: ${url}`);
    }
  });

  it('flags repeated normalized sitemap paths', () => {
    expect(
      collectSitemapInventoryViolations(
        [
          { url: 'https://jov.ie/artist-profiles' },
          { url: 'https://jov.ie/artist-profiles' },
        ],
        { manifest: [] }
      )
    ).toContain('duplicate sitemap url: /artist-profiles');
  });
});

describe('publicationManifest', () => {
  it.each([
    [false, 307, '/changelog', true],
    [false, 307, 'https://preview.example/changelog', true],
    [false, 307, 'https://other.example/changelog', false],
    [false, 307, '/product', false],
    [false, 307, null, false],
    [false, 308, '/changelog', false],
    [false, 302, '/changelog', false],
    [true, 307, '/changelog', false],
  ] as const)(
    'certifies engineering published=%s with %s to %s as passed=%s',
    (published, status, location, passed) => {
      const target = sweepTargets(publicationManifest(published)).find(
        t => t.pathname === '/engineering'
      );
      if (!target) throw new Error('Missing Engineering sweep target');
      const [result] = certifySweep({
        sourceSha: 'a'.repeat(40),
        runRef: 'publication-test',
        now: new Date('2026-09-29T12:00:00Z'),
        llmsTxt: null,
        pages: [
          {
            target,
            status,
            location,
            source: 'https://preview.example/engineering',
            html: '',
          },
        ],
      });
      expect(result?.certification.passed).toBe(passed);
      expect(result?.stageReceipt.passed).toBe(passed);
      expect(result?.packet.subject.kind).toBe('marketing-route');
    }
  );

  it.each([false, true])(
    'checks the Engineering index against publication state %s',
    published => {
      const manifest = publicationManifest(published);
      const route = sweepTargets(manifest).find(
        t => t.pathname === '/engineering'
      );
      if (!route) throw new Error('Missing Engineering sweep target');
      expect(route.inSitemap).toBe(published);
      expect(siblingPathMatcher(manifest)('/engineering')).toBe(published);
      for (const noindex of [true, false]) {
        const results = certifySweep({
          sourceSha: 'a'.repeat(40),
          runRef: 'publication-test',
          now: new Date('2026-09-29T12:00:00Z'),
          llmsTxt: null,
          pages: [
            {
              target: route,
              status: 200,
              source: 'test',
              html: `<html><head>${noindex ? '<meta name="robots" content="noindex">' : ''}</head><body><h1>Engineering</h1></body></html>`,
            },
          ],
        });
        const checks = results[0]?.certification.checks ?? [];
        const errors = checks.filter(c => c.status === 'failed').map(c => c.id);
        expect(
          errors.includes('indexability') || errors.includes('sitemap')
        ).toBe(published === noindex);
        expect(errors.includes('geo-orphan')).toBe(published);
        expect(errors.includes('temporary-redirect')).toBe(!published);
      }
    }
  );
});

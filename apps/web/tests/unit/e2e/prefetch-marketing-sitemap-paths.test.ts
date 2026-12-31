import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  filterMarketingHeadingSitemapPathnames,
  isMarketingHeadingHtmlPathname,
  isNestedSitemapPathname,
  readMarketingSitemapPathnamesFromPublicDir,
} from '../../e2e/utils/prefetch-marketing-sitemap-paths';

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function fixturePublicDir(indexXml: string, childXml: string): string {
  const dir = path.join(os.tmpdir(), `sitemap-fixture-${Date.now()}`);
  tempDirs.push(dir);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'sitemap.xml'), indexXml);
  writeFileSync(path.join(dir, 'sitemap-0.xml'), childXml);
  return dir;
}

describe('filterMarketingHeadingSitemapPathnames', () => {
  it('drops production-blocked preview routes', () => {
    expect(
      filterMarketingHeadingSitemapPathnames([
        '/pricing',
        '/engineering/preview',
        '/engineering/verified-changelog',
      ])
    ).toEqual(['/pricing', '/engineering/verified-changelog']);
  });
});

describe('isNestedSitemapPathname', () => {
  it('matches sitemap chunk files only', () => {
    expect(isNestedSitemapPathname('/sitemap-0.xml')).toBe(true);
    expect(isNestedSitemapPathname('/feed.xml')).toBe(false);
  });
});

describe('isMarketingHeadingHtmlPathname', () => {
  it('rejects JSON feed pathnames but keeps semver changelog entries', () => {
    expect(isMarketingHeadingHtmlPathname('/changelog/feed.json')).toBe(false);
    expect(isMarketingHeadingHtmlPathname('/engineering/feed.json')).toBe(
      false
    );
    expect(isMarketingHeadingHtmlPathname('/changelog/26.4.217')).toBe(true);
    expect(isMarketingHeadingHtmlPathname('/pricing')).toBe(true);
  });
});

describe('readMarketingSitemapPathnamesFromPublicDir', () => {
  it('ignores non-sitemap xml entries in the index', () => {
    const publicDir = fixturePublicDir(
      `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap><loc>https://jov.ie/sitemap-0.xml</loc></sitemap>
  <sitemap><loc>https://jov.ie/feed.xml</loc></sitemap>
</sitemapindex>`,
      `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://jov.ie/pricing</loc></url>
</urlset>`
    );
    expect(readMarketingSitemapPathnamesFromPublicDir(publicDir)).toEqual([
      '/pricing',
    ]);
  });

  it('walks a sitemap index into url pathnames', () => {
    const publicDir = fixturePublicDir(
      `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap><loc>https://jov.ie/sitemap-0.xml</loc></sitemap>
</sitemapindex>`,
      `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://jov.ie/</loc></url>
  <url><loc>https://jov.ie/pricing</loc></url>
  <url><loc>https://jov.ie/blog/hello</loc></url>
</urlset>`
    );

    expect(
      readMarketingSitemapPathnamesFromPublicDir(publicDir).sort()
    ).toEqual(['/', '/blog/hello', '/pricing']);
  });

  it('drops JSON feed urls from the urlset', () => {
    const publicDir = fixturePublicDir(
      `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap><loc>https://jov.ie/sitemap-0.xml</loc></sitemap>
</sitemapindex>`,
      `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>https://jov.ie/changelog</loc></url>
  <url><loc>https://jov.ie/changelog/feed.json</loc></url>
  <url><loc>https://jov.ie/changelog/whats-new.json</loc></url>
  <url><loc>https://jov.ie/engineering/feed.json</loc></url>
</urlset>`
    );

    expect(readMarketingSitemapPathnamesFromPublicDir(publicDir)).toEqual([
      '/changelog',
    ]);
  });
});

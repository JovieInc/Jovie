import type { Metadata } from 'next';
import { expect, it, vi } from 'vitest';
import { generateMetadata as generateHomeMetadata } from '../../app/(home)/page';
import { metadata as artistProfilesMetadata } from '../../app/(marketing)/artist-profiles/page';
import { metadata as downloadMetadata } from '../../app/(marketing)/download/page';

// Start with the sitemap-listed marketing pages already in the metadata
// ratchet. Redirect aliases and the representative profile fixture are excluded.
const MARKETING_PAGES = [
  { path: '/', metadata: generateHomeMetadata },
  { path: '/artist-profiles', metadata: () => artistProfilesMetadata },
  { path: '/download', metadata: () => downloadMetadata },
] as const;
const SITEMAP_ORIGIN = 'https://jov.ie';

function readPageTitle(title: Metadata['title']): string {
  if (typeof title === 'string') return title;
  if (title && 'absolute' in title && typeof title.absolute === 'string') {
    return title.absolute;
  }
  return title && 'default' in title ? title.default : '';
}

it('expects each covered marketing page to have its own title, description, and canonical URL', async () => {
  const titles = new Map<string, string>();
  const descriptions = new Map<string, string>();

  for (const page of MARKETING_PAGES) {
    const { path } = page;
    const metadata = await page.metadata();
    const canonical = metadata.alternates?.canonical;
    const canonicalUrl =
      canonical && typeof canonical === 'object' && 'url' in canonical
        ? canonical.url
        : canonical;

    expect(
      canonicalUrl?.toString().trim(),
      `${path}: missing canonical`
    ).toBeTruthy();
    expect(
      new URL(String(canonicalUrl), metadata.metadataBase ?? SITEMAP_ORIGIN)
        .href,
      `${path}: canonical must match the sitemap URL`
    ).toBe(new URL(path, SITEMAP_ORIGIN).href);

    const title = readPageTitle(metadata.title)
      .trim()
      .toLowerCase()
      .replace(/\s+/gu, ' ');
    const description =
      metadata.description?.trim().toLowerCase().replace(/\s+/gu, ' ') ?? '';
    expect(title, `${path}: missing title`).not.toBe('');
    expect(description, `${path}: missing description`).not.toBe('');
    expect(titles.get(title), `${path}: duplicate title`).toBeUndefined();
    expect(
      descriptions.get(description),
      `${path}: duplicate description`
    ).toBeUndefined();

    titles.set(title, path);
    descriptions.set(description, path);
  }
});

it('publishes every covered marketing page in the sitemap', async () => {
  vi.resetModules();
  vi.doMock('next/server', async importOriginal => ({
    ...(await importOriginal<typeof import('next/server')>()),
    connection: async () => {},
  }));
  vi.doMock('next/cache', async importOriginal => ({
    ...(await importOriginal<typeof import('next/cache')>()),
    unstable_cache: (callback: () => Promise<unknown>) => callback,
  }));
  vi.doMock('@/lib/env-server', () => ({
    env: { DATABASE_URL: undefined },
  }));
  vi.doMock('@/lib/blog/getBlogPosts', () => ({
    getBlogPosts: vi.fn().mockResolvedValue([]),
    slugifyCategory: (value: string) => value.toLowerCase(),
  }));

  try {
    const { default: sitemap } = await import('../../app/sitemap');
    const entries = await sitemap();
    const publishedUrls = new Set(
      entries.map(entry => new URL(entry.url).href)
    );
    for (const { path } of MARKETING_PAGES) {
      expect(
        publishedUrls.has(new URL(path, SITEMAP_ORIGIN).href),
        `${path}: missing from sitemap`
      ).toBe(true);
    }
  } finally {
    vi.doUnmock('next/server');
    vi.doUnmock('next/cache');
    vi.doUnmock('@/lib/env-server');
    vi.doUnmock('@/lib/blog/getBlogPosts');
  }
});

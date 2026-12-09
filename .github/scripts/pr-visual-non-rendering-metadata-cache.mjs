// JOV-12666: Sitemap XML, retired JSON endpoints, and cache plumbing have
// no browser surface. The story endpoints delegate image composition to
// separate renderers. Their response caching is an HTTP contract.
export const PUBLIC_METADATA_CACHE_FILES = [
  'apps/web/app/api/featured-creators/route.ts',
  'apps/web/app/api/revalidate/featured-creators/route.ts',
  'apps/web/app/api/share/story/blog/route.tsx',
  'apps/web/app/api/share/story/playlist/route.tsx',
  'apps/web/app/api/share/story/release/route.tsx',
  'apps/web/app/sitemap.ts',
  'apps/web/lib/cache/index.ts',
  'apps/web/lib/cache/tags.ts',
  'apps/web/lib/featured-creators.ts',
  'apps/web/lib/share/og-image-metadata.ts',
];

/**
 * Cache-Control policy for `next.config.js`'s `headers()` rules.
 *
 * CommonJS: next.config.js requires this directly.
 */

const cacheHeaders = {
  noStore: {
    key: 'Cache-Control',
    value: 'private, no-cache, no-store, must-revalidate',
  },
  revalidate: {
    key: 'Cache-Control',
    value: 'public, max-age=0, must-revalidate',
  },
};

/**
 * Bundled marketing and product imagery. The public catch-all sends
 * `max-age=0, must-revalidate` to every path, but these files are
 * content-addressed (`?v=<hash>`), and the image optimizer copies the *source*
 * response's Cache-Control onto the optimized variant
 * (next/dist/server/image-optimizer.js, `fetchInternalImage`). With the zero,
 * every `/_next/image` request for a product screenshot revalidated in the
 * browser on every view, and each revalidation is a billed CDN request.
 */
const STATIC_IMAGE_DIRECTORIES = [
  'product-screenshots',
  'product-shots',
  'images',
  'img',
  'brand',
  'brand-logos',
  'og',
  'avatars',
  'device-bezels',
];

const STATIC_IMAGE_CACHE_CONTROL = 'public, max-age=31536000, must-revalidate';

const staticImageCacheRule = {
  source: `/:dir(${STATIC_IMAGE_DIRECTORIES.join('|')})/:path*`,
  headers: [{ key: 'Cache-Control', value: STATIC_IMAGE_CACHE_CONTROL }],
};

module.exports = {
  STATIC_IMAGE_CACHE_CONTROL,
  STATIC_IMAGE_DIRECTORIES,
  cacheHeaders,
  staticImageCacheRule,
};

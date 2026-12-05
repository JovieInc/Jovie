// Product shots render on the artist-profiles marketing page (see each spec's
// placements). product-shots.ts reads the manifest and sizes <ProductShot>, and
// a reshoot rewrites the manifest's hashes and capture facts, so either file
// changing is certified on the page that shows the shots.
/** @type {[Set<string>, string]} */
export const PRODUCT_SHOTS_CAPTURE_ROUTE = [
  new Set([
    'apps/web/lib/screenshots/product-shots.ts',
    'apps/web/lib/screenshots/product-shots.manifest.json',
  ]),
  '/artist-profiles',
];

/**
 * Retired marketing routes (JOV-17954). Single source for the permanent
 * (308) redirects in next.config.js and for the cull guard in
 * tests/unit/marketing/retired-marketing-routes.test.ts.
 *
 * Every destination is a live page, never another redirect and never a 404.
 * A retired route must not appear in the header, footer, sitemap or app links.
 */
/** @type {ReadonlyArray<{ readonly source: string; readonly destination: string; readonly permanent: true }>} */
const retiredMarketingRedirects = [
  // No /solutions index page ships; keep it off profile resolution.
  { source: '/solutions', destination: '/solutions/artists' },
  // Duplicates of a better page.
  { source: '/alternatives', destination: '/compare' },
  { source: '/alternatives/linktree', destination: '/compare/linktree' },
  { source: '/alternatives/:slug*', destination: '/compare' },
  { source: '/values', destination: '/about' },
  // Pages with nothing to show and little traffic, sent to the closest live
  // page. /launch, /card, /ai and /engineering stay live: each had real
  // traffic in the 90 days before the cull (JOV-17954 acceptance rule).
  { source: '/integrations', destination: '/developers' },
  { source: '/youtube-thumbnails', destination: '/product' },
  { source: '/instant-merch', destination: '/product' },
].map(route => ({ ...route, permanent: /** @type {const} */ (true) }));

module.exports = { retiredMarketingRedirects };

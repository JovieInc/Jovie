// Reviewed exceptions for the product crawl. ready-gate.mjs counts a route
// the crawl can't load as covered only through an entry here (copied into
// receipt.uncovered with accepted: true). Add a route only in a reviewed PR,
// with the concrete reason; a route the crawl can fill does not belong here.
// An entry applies only while the crawl found no sample for the route, so a
// conditional reason ("crawled once ...") gives way on its own.
// Admin pages are not here (COV-02/COV-03, prod audit 2026-11-28): the crawl
// signs in as a non-admin, so they are reported as not covered (needs admin
// identity) instead of passing as reviewed.

export const ACCEPTED_UNCOVERED = Object.freeze({
  '/app/[...missing]':
    'every unknown /app address: it has no page of its own and always ends in the not-found state in the shell',
  '/drop/[token]':
    'private share-drop link: the token is minted per drop and only its recipients hold it; no page links to one',
  '/p/[token]':
    'secret asset share link: the token is the access grant itself; no page links to one',
  '/v/[token]':
    'secret view share link: the token is the access grant itself; no page links to one',
  '/claim/agent/[draftId]':
    'agent draft claim link: the draft id and handoff code exist only in the link sent to that artist',
  '/content-preview/[versionId]':
    'signed homepage preview: needs an HMAC ?token= for the version, and unsigned versions 404',
  '/investor-portal/[slug]':
    'memo slugs live in the private investor store, not the repo, and every slug 404s without an investor token (closed in production)',
  '/r/[slug]':
    'legacy {releaseSlug}--{profileId} link: needs a profile internal id, which no public page shows; it redirects to /[username]/[slug], which is crawled',
  '/l/[code]':
    'unclaimed Jovie link: codes are minted per recording by POST /api/links and are not listed on any public page',
  '/l/[code]/claim':
    'claim path for unclaimed Jovie links: needs a minted /l/{code} that no public page lists',
  '/out/[id]':
    'wrapped-link interstitial: ids are minted per wrapped sensitive link; crawled when the cert profile links one',
  '/engineering/[slug]':
    'no engineering story is published yet (content/engineering holds drafts only) and dynamicParams is false, so the route has no page; crawled once /sitemap.xml lists one',
  '/playlists/[slug]':
    'no playlist is published yet (/playlists says coming soon and /sitemap.xml lists none); crawled once /sitemap.xml lists one',
  '/playlists/genre/[genre]':
    'a genre hub 404s unless a published playlist carries the genre, and none is published yet; crawled from the playlist page once one is',
  '/playlists/mood/[mood]':
    'a mood hub 404s unless a published playlist carries the mood, and none is published yet; crawled from the playlist page once one is',
  '/billing/cancel':
    'loading it signed in records a checkout_cancelled analytics event for the test account, and strangers are sent to sign in',
});

// Pages a signed-in load could change the test account from, or that would
// end the session; the stranger crawl still covers them.
export const SIGNED_IN_SKIP =
  /delete|sign-?out|logout|cancel|remove|unsubscribe/;

// Matched by SIGNED_IN_SKIP's words, but the page is only a server redirect,
// so loading it signed in changes nothing (sample-params.test.mjs pins that
// each file still is one). Route -> page file.
export const SIGNED_IN_SAFE = Object.freeze({
  // redirects to /app/settings/data-privacy; deleting needs a click there
  '/app/settings/delete-account':
    'apps/web/app/app/(shell)/settings/delete-account/page.tsx',
  '/app/settings/notifications':
    'apps/web/app/app/(shell)/settings/notifications/page.tsx',
  // redirects to /pricing
  '/billing/remove-branding': 'apps/web/app/billing/remove-branding/page.tsx',
});

/** @param {string} route */
export const skipSignedIn = route =>
  SIGNED_IN_SKIP.test(route) && !Object.hasOwn(SIGNED_IN_SAFE, route);

/**
 * The receipt entry for a route the crawl did not load: the reviewed reason
 * when one is listed, otherwise the crawl's own (which the gate won't accept).
 * kind (needs-admin, no-sample) sorts the gap in the summary's counts.
 * @param {string} route @param {string} reason @param {string} [kind]
 */
export function uncoveredEntry(route, reason, kind) {
  if (Object.hasOwn(ACCEPTED_UNCOVERED, route))
    return { route, reason: ACCEPTED_UNCOVERED[route], accepted: true };
  return kind ? { route, reason, kind } : { route, reason };
}

/**
 * Security header rules for next.config.js, extracted so the config file
 * stays under its size ceiling. The baseline CSP covers routes the proxy
 * never reaches with a nonce (public profiles, marketing, smart links); the
 * proxy replaces the Content-Security-Policy header wholesale on nonce
 * routes. Keep the baseline value identical to
 * BASELINE_CONTENT_SECURITY_POLICY in lib/security/headers.ts.
 */
function buildSecurityHeaderRules({ isVercelPreview }) {
  const securityHeaders = [
    {
      key: 'X-Frame-Options',
      value: 'DENY',
    },
    {
      key: 'X-Content-Type-Options',
      value: 'nosniff',
    },
    {
      key: 'Referrer-Policy',
      value: 'origin-when-cross-origin',
    },
  ];

  const isNonLocalEnv =
    process.env.VERCEL_ENV && process.env.VERCEL_ENV !== 'development';

  if (isNonLocalEnv) {
    securityHeaders.push({
      key: 'Strict-Transport-Security',
      value: 'max-age=31536000; includeSubDomains; preload',
    });
  }

  // Vercel preview deployments back staging.jov.ie. Keep every preview
  // response non-indexable even when route metadata is production-shaped.
  if (isVercelPreview) {
    securityHeaders.push({
      key: 'X-Robots-Tag',
      value: 'noindex, nofollow, noarchive, nosnippet',
    });
  }

  securityHeaders.push(
    {
      key: 'Permissions-Policy',
      value: 'camera=(), microphone=(), geolocation=(self)',
    },
    // Baseline CSP where the proxy sets no nonce policy. The proxy replaces
    // this header wholesale on nonce routes. Keep identical to
    // BASELINE_CONTENT_SECURITY_POLICY in lib/security/headers.ts.
    {
      key: 'Content-Security-Policy',
      value: "base-uri 'self'; object-src 'none'; frame-ancestors 'none'",
    }
  );
  const appMediaPolicy = {
    key: 'Permissions-Policy',
    value: 'camera=(self), microphone=(self), geolocation=(self)',
  };

  // Cache control header helpers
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

  // When several rules set the same key for one path, the LAST rule wins.
  // Keep health identity routes AFTER the general /api rule so their
  // CDN-level no-store headers always apply (JOV-1958: stale public
  // build-info after promote).
  const healthNoStoreHeaders = [
    {
      key: 'Cache-Control',
      value: 'private, no-cache, no-store, must-revalidate',
    },
    { key: 'CDN-Cache-Control', value: 'no-store' },
    { key: 'Vercel-CDN-Cache-Control', value: 'no-store' },
    { key: 'Pragma', value: 'no-cache' },
    { key: 'Expires', value: '0' },
  ];

  const rules = [
    // Order matters: for one path and one header key the LAST matching rule
    // wins. The public catch-all goes first so every private rule below
    // overrides it; never add a rule above it expecting it to stick.
    {
      source: '/(.*)',
      headers: [...securityHeaders, cacheHeaders.revalidate],
    },
    // API default is fail-closed. A handler that is public and cacheable on
    // purpose sets its own Cache-Control, which wins over this default; one
    // that forgets must never be shared-cached (JOV-1958, JOV-7557).
    {
      source: '/api/(.*)',
      headers: [...securityHeaders, cacheHeaders.noStore],
    },
    {
      // Public deployment identity receipt — never CDN-cacheable.
      source: '/api/health/:path*',
      headers: healthNoStoreHeaders,
    },
    {
      // `:path*` does not match the exact root. Keep failure and liveness
      // bodies out of the public CDN cache. Vary stays on this exact rule
      // so build-info and redis keep the shared health header block.
      source: '/api/health',
      headers: [
        ...healthNoStoreHeaders,
        { key: 'Vary', value: 'Authorization, Cookie' },
      ],
    },
    {
      // Billing sync detail is credentialed. A shared cache would replay
      // an authorized body to anonymous callers (JOV-7557).
      source: '/api/billing/health',
      headers: [
        ...healthNoStoreHeaders,
        { key: 'Vary', value: 'Authorization, Cookie' },
      ],
    },
    // Homepage is content-negotiated (HTML vs Markdown). Do not mark it
    // immutable: a year-long HTML object cannot safely mix with Accept.
    {
      source: '/',
      headers: [
        ...securityHeaders,
        cacheHeaders.revalidate,
        {
          key: 'Vary',
          value:
            'Accept, rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch',
        },
        {
          key: 'Link',
          value: '</>; rel="alternate"; type="text/markdown"',
        },
      ],
    },
    // App routes: no cache; the studio needs this origin's camera and mic.
    {
      source: '/app/:path*',
      headers: [...securityHeaders, appMediaPolicy, cacheHeaders.noStore],
    },
    // Whole path segments only: a bare `(go|r|…)(.*)` prefix would also
    // match public paths such as /robots.txt, /report and any profile
    // whose handle starts with "r" or "go".
    {
      source:
        '/:section(go|r|onboarding|account|billing|hud|hud-tv|signin|signup|sso-callback)/:path*',
      headers: [...securityHeaders, cacheHeaders.noStore],
    },
    // Internal render-fixture surface (lib/render-fixture-policy.ts). These
    // pages deny in production; authorized non-production renders must still
    // be non-indexable at the HTTP layer. Direct marker requests are already
    // dropped by proxy.ts — this also covers environments where the proxy
    // does not run.
    {
      source: '/renders/:path*',
      headers: [
        ...securityHeaders,
        { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
      ],
    },
    {
      source: '/:username/profile-mode-render/:path*',
      headers: [
        ...securityHeaders,
        { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
      ],
    },
    // Homepage content-negotiation: later rules win. Keep Accept on Vary
    // together with Next's RSC tokens so a prerendered HTML object cannot
    // be reused for Accept: text/markdown at the CDN. Link survives even
    // when Next overwrites Vary with RSC-only tokens on the HTML shell.
    {
      source: '/',
      headers: [
        cacheHeaders.revalidate,
        {
          key: 'Vary',
          value:
            'Accept, rsc, next-router-state-tree, next-router-prefetch, next-router-segment-prefetch',
        },
        {
          key: 'Link',
          value: '</>; rel="alternate"; type="text/markdown"',
        },
      ],
    },
    // Investor surfaces are never indexable or shared-cacheable, including
    // their 404s and static-extension URLs that proxy.ts does not run for.
    // Later rules win, so this overrides the public catch-all above. The
    // retired public /pitch and /investors paths keep the headers too.
    ...[
      '/investor-portal',
      '/investor-portal/:path*',
      '/pitch',
      '/pitch/:path*',
      '/investors',
      '/investors/:path*',
      '/Jovie-Pitch-Deck.pdf',
    ].map(source => ({
      source,
      headers: [
        cacheHeaders.noStore,
        {
          key: 'X-Robots-Tag',
          value: 'noindex, nofollow, noarchive, nosnippet',
        },
      ],
    })),
  ];
  return rules;
}

module.exports = { buildSecurityHeaderRules };

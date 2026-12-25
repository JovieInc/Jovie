/** @type {import('next').NextConfig} */
const path = require('path');
const withBundleAnalyzer = require('@next/bundle-analyzer')({
  enabled: process.env.ANALYZE === 'true',
});
// Workflow 5's Next adapter loads esbuild on require, and esbuild refuses to
// start under a jsdom global. Next and Node tooling wrap eagerly as before;
// jsdom suites that only read the static config defer it to Next's phase call.
const withWorkflow =
  typeof window === 'undefined'
    ? require('workflow/next').withWorkflow
    : config => (phase, context) =>
        require('workflow/next').withWorkflow(config)(phase, context);
// Read version from canonical source (version.json at monorepo root)
const { version: APP_VERSION } = require('../../version.json');
const {
  legacyProfileAliasRedirects,
} = require('./lib/routing/legacy-profile-alias-redirects');
const {
  cacheHeaders,
  staticImageCacheRule,
} = require('./lib/routing/cache-header-policy');
const {
  legacyReleaseRedirects,
} = require('./lib/routing/legacy-release-redirects');
const retiredMarketingRedirects = require('./lib/routing/retired-marketing-redirects.json');
const {
  writeBuildDeployedAt,
} = require('./scripts/write-build-deployed-at.cjs');
const { getSentryBuildConfig } = require('./lib/sentry/build-config.cjs');
const isVercelPreview = process.env.VERCEL_ENV === 'preview';
const screenshotCatalogTraceIncludes = [
  'screenshot-catalog/current/**/*',
  'public/product-screenshots/**/*',
];
// Relative to apps/web; only paths no runtime code reads. Turbopack matches
// these as unanchored globs (no extglobs) against repo-relative module paths.
// It does not apply them to outputFileTracingIncludes, which it adds last.
const traceExcludes = [
  // Test suites, fixtures and Playwright snapshots. The runtime reads only
  // tests/quarantine.json (lib/testing/quarantine-ledger.server.ts), the one
  // top-level tests/ entry starting with `q`. Use `[^q]`: Next's picomatch
  // reads `[!q]` as "! or q".
  'tests/[^q]*',
  'tests/*/**',
  // Migrations run from scripts, never from a request.
  'drizzle/**',
  // CI and agent report output.
  'reports/**',
  // Lint rule sources and their options.
  'eslint-rules/**',
];

// Sentry build plugin gate. vercel pull writes a non-token placeholder for
// sensitive-typed env vars, which must not enable source map upload. The
// environment name is inlined below so preview events never share production.
const {
  environment: sentryEnvironment,
  release: sentryRelease,
  pluginOptions: sentryPluginOptions,
  turbopackAliases: sentryTurbopackAliases,
} = getSentryBuildConfig(process.env, process.env.SENTRY_AUTH_TOKEN);

const nextConfig = {
  // Local and CI E2E runs use loopback hosts (`localhost` and `127.0.0.1`).
  // Allow both so Next dev accepts asset/server-action requests from either host.
  allowedDevOrigins: ['localhost', '127.0.0.1', '::1', '[::1]'],
  devIndicators: false,
  // Transpile workspace packages for proper module resolution
  transpilePackages: ['@jovie/ui'],
  turbopack: {
    // tsconfig.json paths resolve @/*. A resolveAlias entry for it causes
    // "Could not parse module" in server-only files (JOV-1062, JOV-1063).
    resolveExtensions: ['.tsx', '.ts', '.jsx', '.js', '.mjs', '.json'],
    resolveAlias: sentryTurbopackAliases,
  },
  // React Compiler: auto-memoization to eliminate render loops and manual useMemo/useCallback
  reactCompiler: true,
  typescript: {
    // CI sets NEXT_IGNORE_TYPECHECK=1 — skip during build since typecheck runs separately
    ignoreBuildErrors: !!process.env.NEXT_IGNORE_TYPECHECK,
  },
  // Maps ship only when the Sentry plugin uploads them (deleted from .next
  // after upload) or on non-Vercel CI production builds — the Lighthouse
  // gate's treemap needs served .map files (run 42614405519, JOV-12023).
  productionBrowserSourceMaps:
    Boolean(sentryPluginOptions) ||
    (process.env.NODE_ENV === 'production' &&
      sentryEnvironment === 'development' &&
      !process.env.VERCEL_ENV),
  output: isVercelPreview ? undefined : 'standalone',
  // Monorepo root for standalone output file tracing (prevents lockfile detection warnings)
  outputFileTracingRoot: isVercelPreview
    ? undefined
    : path.join(__dirname, '../../'),
  // Include only runtime files that NFT cannot infer: chat catalogs and the
  // compressed encoder payload only /api/chat/files/confirm expands, staged by
  // scripts/stage-runtime-data.mjs and scripts/stage-chat-ffmpeg.mjs.
  outputFileTracingIncludes: {
    '/app/admin/growth': ['runtime-data/canon/growth-loops.jsonl'],
    '/*': [
      'runtime-data/CHANGELOG.md',
      'runtime-data/docs/FEATURE_REGISTRY.md',
      'runtime-data/apps/eve-pilot/identities/jovie/instructions.md',
      'runtime-data/apps/eve-pilot/identities/summer/instructions.md',
      'tests/quarantine.json',
      'content/**/*',
      // Blog catalog validation checks these assets with fs.access at request time.
      'public/images/blog/**/*',
      'lib/chat/knowledge/topics/**/*',
      'lib/chat/skills/library/**/*',
      'public/fonts/Satoshi-Bold.ttf',
      'public/fonts/DMSans-Regular.ttf',
    ],
    '/.well-known/agent-skills/**': ['runtime-data/skills/jovie/SKILL.md'],
    '/api/ovie/mcp': ['runtime-data/canon/invariants.jsonl'],
    '/api/chat/files/confirm': ['runtime-data/chat-ffmpeg/*'],
    '/api/ovie/certifications': ['runtime-data/docs/certification/**/*'],
    '/api/ovie/certifications/**': ['runtime-data/docs/certification/**/*'],
    '/api/admin/outbound/readiness': [
      'runtime-data/scripts/funnel-judge/trend.jsonl',
    ],
    '/app/admin/screenshots': screenshotCatalogTraceIncludes,
    '/api/admin/screenshots/**': screenshotCatalogTraceIncludes,
  },
  // Dynamic fs paths make NFT over-approximate and copy repo files no route
  // reads into server functions (e2e PNG snapshots, 45 MB of drizzle migration
  // snapshots). tests/unit/ci/vercel-config.test.ts proves no exclude drops a
  // runtime file.
  outputFileTracingExcludes: {
    '**': traceExcludes,
  },
  // Note: previously we set outputFileTracingIncludes with globs into
  // node_modules/.pnpm/node_modules/{import,require}-in-the-middle. Those
  // paths start with pnpm's virtual-store symlink layer AND the target
  // directories contain nested symlinks (e.g. to acorn, debug). Vercel's
  // serverless packager rejects serverless function bundles that contain
  // symlinks with "patch_build_4xx: framework produced an invalid
  // deployment package for a Serverless Function", which kept every
  // production deploy in ERROR state from 2026-04-23 onward. The last
  // known-good production deploy (b387eb1, 2026-04-16) shipped without
  // this include and was healthy. If public-route smoke / Lighthouse
  // starts 500ing again because Sentry's interception helpers get
  // externalized, re-introduce the includes via a non-symlinked path
  // (e.g. `.npmrc` public-hoist-pattern or a post-build dereference
  // step) instead of pnpm virtual-store globs.
  // Build optimizations
  poweredByHeader: false,
  // JOV-7985: Node.js is supported; enable after the dated migration exception clears.
  // JOV-7987: Cache Components requires migrating route-segment exports and
  // validating this entire app. Node.js is supported; the explicit `runtime`
  // export is rejected in 16.4.1. Keep the rendering migration separate from
  // the security upgrade; existing persistent Data Cache boundaries remain.
  images: {
    localPatterns: [
      {
        pathname: '/**',
      },
    ],
    // Remote image patterns for Next.js image optimization.
    // Keep in sync with constants/platforms/cdn-domains.ts — verified by sync test.
    remotePatterns: [
      // ── Music DSPs ────────────────────────────────────────
      { protocol: 'https', hostname: 'i.scdn.co' }, // Spotify
      { protocol: 'https', hostname: '*.scdn.co' }, // Spotify CDN
      { protocol: 'https', hostname: '*.spotifycdn.com' }, // Spotify CDN
      { protocol: 'https', hostname: '*.mzstatic.com' }, // Apple Music
      { protocol: 'https', hostname: '*.ytimg.com' }, // YouTube / YouTube Music
      { protocol: 'https', hostname: '*.ggpht.com' }, // YouTube channel avatars
      { protocol: 'https', hostname: '*.sndcdn.com' }, // SoundCloud
      { protocol: 'https', hostname: '*.bcbits.com' }, // Bandcamp
      { protocol: 'https', hostname: '*.tidal.com' }, // Tidal
      { protocol: 'https', hostname: '*.dzcdn.net' }, // Deezer
      { protocol: 'https', hostname: 'm.media-amazon.com' }, // Amazon Music
      { protocol: 'https', hostname: '*.ssl-images-amazon.com' }, // Amazon Music CDN
      { protocol: 'https', hostname: '*.sndimg.com' }, // Pandora
      { protocol: 'https', hostname: 'content-images.p-cdn.com' }, // Pandora CDN
      { protocol: 'https', hostname: 'geo-media.beatport.com' }, // Beatport

      // ── Social Networks ───────────────────────────────────
      { protocol: 'https', hostname: '*.cdninstagram.com' }, // Instagram
      { protocol: 'https', hostname: '*.fbcdn.net' }, // Facebook / Instagram CDN
      { protocol: 'https', hostname: '*.fbsbx.com' }, // Facebook
      { protocol: 'https', hostname: '*.twimg.com' }, // Twitter/X
      { protocol: 'https', hostname: '*.tiktokcdn.com' }, // TikTok
      { protocol: 'https', hostname: '*.tiktokcdn-us.com' }, // TikTok US CDN
      { protocol: 'https', hostname: '*.licdn.com' }, // LinkedIn
      { protocol: 'https', hostname: '*.sc-cdn.net' }, // Snapchat
      { protocol: 'https', hostname: '*.pinimg.com' }, // Pinterest
      { protocol: 'https', hostname: '*.redd.it' }, // Reddit
      { protocol: 'https', hostname: '*.redditstatic.com' }, // Reddit

      // ── Creator Platforms ─────────────────────────────────
      { protocol: 'https', hostname: '*.jtvnw.net' }, // Twitch
      { protocol: 'https', hostname: 'cdn.discordapp.com' }, // Discord
      { protocol: 'https', hostname: '*.patreonusercontent.com' }, // Patreon
      { protocol: 'https', hostname: '*.substackcdn.com' }, // Substack
      { protocol: 'https', hostname: 'miro.medium.com' }, // Medium
      { protocol: 'https', hostname: 'avatars.githubusercontent.com' }, // GitHub
      { protocol: 'https', hostname: 'mir-s3-cdn-cf.behance.net' }, // Behance
      { protocol: 'https', hostname: 'cdn.dribbble.com' }, // Dribbble

      // ── Link Aggregators ──────────────────────────────────
      { protocol: 'https', hostname: 'linktr.ee' }, // Linktree
      { protocol: 'https', hostname: '*.linktr.ee' }, // Linktree
      { protocol: 'https', hostname: 'books.google.com' }, // Google Books covers
      { protocol: 'https', hostname: 'covers.openlibrary.org' }, // Open Library covers

      // ── Auth / Avatar Providers ───────────────────────────
      { protocol: 'https', hostname: 'images.clerk.dev' },
      { protocol: 'https', hostname: 'img.clerk.com' },
      { protocol: 'https', hostname: '*.googleusercontent.com' },
      { protocol: 'https', hostname: '*.gravatar.com' },
      { protocol: 'https', hostname: 'images.unsplash.com' },

      // ── Infrastructure ────────────────────────────────────
      { protocol: 'https', hostname: 'api.qrserver.com' },
      { protocol: 'https', hostname: '*.blob.vercel-storage.com' },
      { protocol: 'https', hostname: '*.supabase.co' },
      { protocol: 'https', hostname: '*.supabase.in' },
      { protocol: 'https', hostname: 'vercel.live' },
      { protocol: 'https', hostname: 'vercel.com' },
      { protocol: 'https', hostname: 'www.googletagmanager.com' }, // GTM conversion tracking pixels
    ],
    formats: ['image/avif', 'image/webp'],
    qualities: [25, 50, 75, 85, 100],
    deviceSizes: [640, 750, 828, 1080, 1200, 1920, 2880],
    imageSizes: [64, 96, 128, 256, 384, 400, 1024],
    minimumCacheTTL: 60 * 60 * 24 * 365, // 1 year for better caching
    dangerouslyAllowSVG: true,
    contentSecurityPolicy: "default-src 'self'; script-src 'none'; sandbox;",
  },
  async headers() {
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

    securityHeaders.push({
      key: 'Permissions-Policy',
      value: 'camera=(), microphone=(), geolocation=(self)',
    });
    const appMediaPolicy = {
      key: 'Permissions-Policy',
      value: 'camera=(self), microphone=(self), geolocation=(self)',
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

    // Desktop reads the deployed commit off responses it already makes, not a
    // build-info poll (JOV-17313). Same order as resolveCommitSha.
    const { NEXT_PUBLIC_BUILD_SHA: b, VERCEL_GIT_COMMIT_SHA: v } = process.env;
    const buildSha = [b, v, process.env.GITHUB_SHA]
      .map(sha => sha?.trim())
      .find(sha => /^[0-9a-f]{40}$/.test(sha ?? ''));
    const buildHeaders = buildSha
      ? [{ key: 'X-Jovie-Build', value: buildSha }]
      : [];

    return [
      // Order matters: for one path and one header key the LAST matching rule
      // wins. The public catch-all goes first so every private rule below
      // overrides it; never add a rule above it expecting it to stick.
      {
        source: '/(.*)',
        headers: [...securityHeaders, ...buildHeaders, cacheHeaders.revalidate],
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
      // Static marketing and product imagery caches in the browser for a year
      // (lib/routing/static-asset-cache.js). The image optimizer inherits the
      // source file's Cache-Control, so this is also what stops /_next/image
      // from re-requesting every variant of a screenshot on each view.
      {
        source: staticImageCacheRule.source,
        headers: [...securityHeaders, ...staticImageCacheRule.headers],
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
  },
  async redirects() {
    // VIP username aliases (case-insensitive handling)
    // Add both lowercase and mixed-case variants for each alias
    const vipUsernameRedirects = [
      // Tim White → Tim
      { source: '/timwhite', destination: '/tim', permanent: true },
      { source: '/TimWhite', destination: '/tim', permanent: true },
      { source: '/Timwhite', destination: '/tim', permanent: true },
      { source: '/TIMWHITE', destination: '/tim', permanent: true },
    ];

    // JOV-17949: /you and /u hop to the live claim page until the parked
    // claim page replaces them. Temporary (307). Query strings are kept.
    const claimAliasCaseVariants = word => {
      const chars = [...word];
      return Array.from({ length: 1 << chars.length }, (_, mask) =>
        chars
          .map((char, index) =>
            mask & (1 << index) ? char.toUpperCase() : char
          )
          .join('')
      );
    };
    const claimAliasRedirects = ['you', 'u'].flatMap(alias =>
      claimAliasCaseVariants(alias).map(source => ({
        source: `/${source}`,
        destination: '/claim',
        permanent: false,
      }))
    );

    const legacyAppRedirects = [
      { source: '/account', destination: '/app/settings/account' },
      { source: '/app/dashboard', destination: '/app' },
      { source: '/app/dashboard/overview', destination: '/app' },
      ...legacyReleaseRedirects,
      // NOTE: shell-owned aliases such as /app/profile, /app/tipping,
      // /app/earnings, /app/contacts, /app/tour-dates, and dashboard profile
      // aliases are intentionally omitted here. App Router pages handle their
      // final destination so middleware can preserve the requested deep link
      // for unauthenticated users.
      { source: '/app/dashboard/chat', destination: '/app/chat' },
      { source: '/app/settings', destination: '/app/settings/account' },
      {
        source: '/app/settings/artist-profile',
        destination: '/app/settings/profile',
      },
      {
        source: '/app/settings/appearance',
        destination: '/app/settings/account',
      },
      {
        source: '/app/settings/delete-account',
        destination: '/app/settings/data-privacy',
      },
      {
        source: '/app/settings/retargeting-ads',
        destination: '/app/settings/audience',
      },
      {
        source: '/app/referrals',
        destination: '/app/settings/referral',
      },
      {
        source: '/app/settings/remove-branding',
        destination: '/app/settings/profile',
      },
      {
        source: '/app/settings/ad-pixels',
        destination: '/app/settings/audience',
      },
      {
        source: '/app/settings/branding',
        destination: '/app/settings/profile',
      },
      {
        source: '/app/admin/waitlist',
        destination: '/app/ov/people?view=waitlist',
      },
      {
        source: '/app/admin/creators',
        destination: '/app/ov/people?view=creators',
      },
      {
        source: '/app/admin/users',
        destination: '/app/ov/people?view=users',
      },
      {
        source: '/app/admin/feedback',
        destination: '/app/ov/people?view=feedback',
      },
      {
        source: '/app/admin/leads',
        destination: '/app/ov/growth?view=leads',
      },
      {
        source: '/app/admin/outreach',
        destination: '/app/ov/growth?view=outreach',
      },
      {
        source: '/app/admin/campaigns',
        destination: '/app/ov/growth?view=campaigns',
      },
      {
        source: '/app/admin/ingest',
        destination: '/app/ov/growth?view=ingest',
      },
      // Keep legacy Needs You links opening the canonical Inbox.
      { source: '/app/ov/needs-you', destination: '/app/ov/inbox' },
      // Fleet lives at Operations; /app/ov/fleet has no route of its own.
      { source: '/app/ov/fleet', destination: '/app/ov/operations' },
      { source: '/app/admin/needs-you', destination: '/app/ov/inbox' },
      {
        source: '/app/admin/:path*',
        destination: '/app/ov/:path*',
      },
    ].map(route => ({
      ...route,
      permanent: false,
    }));

    return [
      // Legal page redirects
      {
        source: '/privacy',
        destination: '/legal/privacy',
        permanent: true,
      },
      {
        source: '/terms',
        destination: '/legal/terms',
        permanent: true,
      },
      {
        source: '/cookies',
        destination: '/legal/cookies',
        permanent: true,
      },
      {
        source: '/sign-up',
        destination: '/signup',
        permanent: true,
      },
      {
        source: '/sign-in',
        destination: '/signin',
        permanent: true,
      },
      {
        source: '/app/analytics',
        destination: '/app/audience',
        permanent: false,
      },
      {
        source: '/app/dashboard/analytics',
        destination: '/app/audience',
        permanent: false,
      },
      ...legacyAppRedirects,
      // Legacy profile deep links (`/dualipa/listen`) redirect at the edge,
      // before the Node proxy. The catch-all resolver remains for collisions
      // via `?alias-content=1` or the `jovie_alias_content` hold cookie.
      ...legacyProfileAliasRedirects(),
      { source: '/tips', destination: '/pay', permanent: true },
      { source: '/directory', destination: '/artists', permanent: true },
      // JOV-16765: the demo video never shipped, so these always went to /product.
      { source: '/demo/video', destination: '/product', permanent: false },
      { source: '/demovideo', destination: '/product', permanent: false },
      // Consolidate the singular marketing alias onto the canonical lander.
      // Use an explicit 301 for search engines and existing inbound links.
      {
        source: '/artist-profile',
        destination: '/artist-profiles',
        statusCode: 301,
      },
      ...retiredMarketingRedirects.map(r => ({ ...r, permanent: true })),
      {
        source: '/engagement-engine',
        destination: '/artist-notifications',
        permanent: true,
      },
      // Legacy launch-campaign links now use the canonical, indexed pricing
      // page. Next.js preserves the original query string, including UTM
      // attribution, when a redirect destination does not supply one.
      {
        source: '/launch/pricing',
        destination: '/pricing',
        permanent: true,
      },
      // Press / brand aliases — journalists searching "Jovie press kit"
      // land on the brand kit's Downloads section.
      {
        source: '/press',
        destination: '/brand#downloads',
        permanent: false,
      },
      {
        source: '/press-kit',
        destination: '/brand#downloads',
        permanent: false,
      },
      // VIP username redirects
      ...vipUsernameRedirects,
      ...claimAliasRedirects,
    ];
  },
  async rewrites() {
    // Only sources issued by Jovie's legacy QR/link helpers become ISR path
    // variants. Arbitrary query values still resolve through the source-less
    // fallback below, so reserved characters cannot alter the private path or
    // create an unbounded cache-key surface.
    const profileModeAliasSourcePattern = '^(?<profileSource>link|qr)$';
    const profileQueryModePattern =
      '^(?<profileMode>listen|pay|subscribe|about|contact|tour|releases|tip)$';
    const profileModeAliasRewrites = [
      'listen',
      'music',
      'releases',
      'subscribe',
      'tip',
      'tour',
      'shows',
      'events',
      'contact',
    ].flatMap(alias => [
      {
        source: `/:username/${alias}`,
        has: [
          {
            type: 'query',
            key: 'source',
            value: profileModeAliasSourcePattern,
          },
        ],
        destination: `/:username/${alias}/__profile-mode-alias/resolve/:profileSource`,
      },
      {
        source: `/:username/${alias}`,
        destination: `/:username/${alias}/__profile-mode-alias/resolve`,
      },
    ]);

    // Social shortcut aliases: jov.ie/{username}/{platform} (ig, tt, x, yt,
    // sp, web) serve the live /{username}/s/{platform} route handler, so the
    // bare slug 301s to the artist's social URL and records the same
    // 'social_shortcut' click. Keep this alternation in sync with
    // SOCIAL_SHORTCUT_SLUG_MAP in lib/social/shortcut-platforms.ts.
    // @see JOV-5072
    const socialShortcutAliasRewrites = [
      {
        source: '/:username/:platform(ig|tt|x|yt|sp|web)',
        destination: '/:username/s/:platform',
      },
    ];

    return {
      beforeFiles: [
        {
          source: '/hud/wiki',
          destination: '/app/ov/wiki',
        },
        {
          source: '/hud/wiki/:path*',
          destination: '/app/ov/wiki/:path*',
        },
        // Default /hud is a filesystem route outside /app/(shell). Intercept
        // it before that page so Ops inherits sidebar + app chrome. A signed
        // kiosk token is the only presentation boundary; browser fullscreen
        // expands the existing main-content surface. `fs=1` is the third
        // exemption (JOV-7126): it is the only way to reach the isolated
        // apps/web/app/hud/page.tsx source directly (screen-cert producer
        // web.hud-isolated, per scripts/invariants/screen-certification.mjs),
        // which documented this exemption before it actually existed here —
        // that source page stays admin-gated on its own
        // (getCurrentAdminPageAccess), so this exemption does not widen who
        // can reach it, only which of the two equivalent pages renders.
        {
          source: '/hud',
          missing: [
            { type: 'query', key: 'fs', value: '1' },
            { type: 'query', key: 'kiosk' },
            { type: 'query', key: 'mode', value: 'kiosk' },
          ],
          destination: '/app/ov/hud',
        },
      ],
      // Run after concrete filesystem routes but before /[username]/[slug].
      // The catch-all resolver checks published, renamed, and unpublished
      // content before falling back to the legacy profile-mode redirect.
      afterFiles: [
        ...profileModeAliasRewrites,
        ...socialShortcutAliasRewrites,
        {
          source: '/:username',
          has: [
            {
              type: 'query',
              key: 'mode',
              value: profileQueryModePattern,
            },
          ],
          destination:
            '/:username/profile-mode-render/:profileMode/__profile-mode-alias',
        },
        {
          source: '/app/ov/:path*',
          destination: '/app/admin/:path*',
        },
      ],
      fallback: [],
    };
  },
  env: {
    // Build-time env vars — these get inlined into client bundles by Next.js
    NEXT_PUBLIC_APP_VERSION: APP_VERSION,
    NEXT_PUBLIC_BUILD_SHA: (
      process.env.NEXT_PUBLIC_BUILD_SHA ||
      process.env.VERCEL_GIT_COMMIT_SHA ||
      ''
    ).slice(0, 7),
    // Sentry's release tag must retain the full build identity. The UI only
    // needs a short SHA, but production-gate attribution must be exact.
    NEXT_PUBLIC_SENTRY_RELEASE: sentryRelease || '',
    // Distinct from NODE_ENV. Release gates filter environment:vercel-production.
    NEXT_PUBLIC_SENTRY_ENVIRONMENT: sentryEnvironment,
    NEXT_PUBLIC_CI: process.env.CI === 'true' ? 'true' : 'false',
  },
  // Keep @statsig/statsig-node-core external so Next.js does not webpack-bundle
  // the NAPI package. When bundled, the hash-prefixed import path that Next.js
  // generates (`@statsig/statsig-node-core-<hash>`) cannot be resolved at
  // runtime on Vercel — Vercel file-tracing cannot follow hashed require()
  // paths to locate the platform-native .node binary. Marking it external
  // restores the original require path so Vercel's tracer includes the correct
  // linux-x64 or linux-arm64 binary in the serverless function bundle.
  // See JOV-2322.
  serverExternalPackages: ['@statsig/statsig-node-core'],
  experimental: {
    // GitHub-hosted ubuntu-latest/24.04 runners are 4 vCPU / 16 GB RAM — cap
    // at 4 (was 2, which halved build parallelism; revert to 2 if OOM recurs).
    cpus: process.env.GITHUB_ACTIONS === 'true' ? 4 : undefined,
    // Enable auth interrupts for unauthorized()/forbidden() in server components
    authInterrupts: true,
    // Cache client-side RSC responses to prevent skeleton flashes on navigation.
    // Next.js 15+ defaults dynamic routes to 0s (always re-fetch), which causes
    // unnecessary skeleton loaders on every page switch. Mutations that need
    // immediate RSC refresh can still use router.refresh() selectively.
    staleTimes: {
      dynamic: 30, // Cache dynamic RSC responses for 30s
      static: 300, // Cache static RSC responses for 5 min
    },
    // Disable optimizeCss to avoid critters dependency issues
    // optimizeCss: true,
    // lucide-react, @headlessui/react and recharts are optimized by default
    // (Next 16 optimizePackageImports docs); list only the extras.
    optimizePackageImports: [
      '@jovie/ui',
      'web-vitals', // Prevent ChunkLoadError in E2E tests
      '@radix-ui/react-dialog',
      '@radix-ui/react-dropdown-menu',
      '@radix-ui/react-popover',
      '@radix-ui/react-select',
      '@radix-ui/react-tabs',
      '@radix-ui/react-tooltip',
      '@radix-ui/react-avatar',
      '@radix-ui/react-checkbox',
      '@radix-ui/react-switch',
      '@radix-ui/react-toggle',
      '@radix-ui/react-toggle-group',
      '@radix-ui/react-label',
      '@radix-ui/react-separator',
      '@radix-ui/react-slot',
      '@radix-ui/react-alert-dialog',
      '@radix-ui/react-radio-group',
      '@tanstack/react-pacer',
      'clsx',
      'class-variance-authority',
      '@dnd-kit/core',
      '@dnd-kit/sortable',
      '@dnd-kit/utilities',
      'framer-motion',
      'motion',
      // Motion's React entry declares full motion aliases beside wildcard
      // exports. Resolve named helpers to their leaves before bundling.
      'motion/react',
      'zod',
      '@tanstack/react-table',
      '@tanstack/react-virtual',
    ],
    // Web vitals attribution with valid metric names only
    webVitalsAttribution: ['CLS', 'FCP', 'INP', 'LCP', 'TTFB'],
  },
  compiler: {
    // Keep console logs in Vercel Preview builds for debugging
    removeConsole:
      process.env.NODE_ENV === 'production' &&
      process.env.VERCEL_ENV !== 'preview',
  },
};

// Vercel Toolbar: only on Vercel preview deploys (not local dev, not production).
// Opt-in locally with NEXT_ENABLE_TOOLBAR=1 if needed.
const enableVercelToolbar =
  process.env.VERCEL_ENV === 'preview' ||
  process.env.NEXT_ENABLE_TOOLBAR === '1';
const withVercelToolbar = enableVercelToolbar
  ? require('@vercel/toolbar/plugins/next')()
  : config => config;

/**
 * Attaches base pre-plugin static config properties so config-inspection tests
 * can call fields such as `config.redirects()` after plugins wrap the export.
 * Plugin-level additions such as the Sentry tunnel rewrite are not reflected.
 */
function exposeBaseStaticConfigForTooling(config) {
  if (typeof config !== 'function') {
    return config;
  }

  return Object.assign(config, {
    experimental: nextConfig.experimental,
    headers: nextConfig.headers,
    images: nextConfig.images,
    outputFileTracingIncludes: nextConfig.outputFileTracingIncludes,
    outputFileTracingExcludes: nextConfig.outputFileTracingExcludes,
    redirects: nextConfig.redirects,
    rewrites: nextConfig.rewrites,
  });
}

// Apply plugins in order: workflow -> bundle analyzer -> vercel toolbar -> sentry.
// `withWorkflow()` must stay active even while AgentOS workflows are runtime-gated
// so WDK directives compile before PR5 adds the first dry-run workflow.
module.exports = exposeBaseStaticConfigForTooling(
  withVercelToolbar(withBundleAnalyzer(withWorkflow(nextConfig)))
);

// Sentry build plugin: source map upload + tunnel route only when upload auth
// exists. Generic CI public-audit builds run production standalone without
// Sentry upload credentials; applying the plugin there has caused generated
// interception helpers to be externalized without being copied into standalone.
// The Sentry runtime SDK (sentry.server.config.ts) works independently.
const { withSentryConfig } = require('@sentry/nextjs/config');

function withBuildDeployedAtStamp(config) {
  const wrapped = (phase, context) => {
    // Once, before compilation. Server startup reloads this file under
    // phase-production-server and must not mint a new stamp (JOV-8658).
    if (phase === 'phase-production-build') {
      writeBuildDeployedAt();
    }
    return typeof config === 'function' ? config(phase, context) : config;
  };
  return exposeBaseStaticConfigForTooling(wrapped);
}

module.exports = withBuildDeployedAtStamp(
  exposeBaseStaticConfigForTooling(
    sentryPluginOptions
      ? withSentryConfig(module.exports, sentryPluginOptions)
      : module.exports
  )
);

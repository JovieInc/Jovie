import {
  getCspConnectSrcDomains,
  getCspImgSrcDomains,
  getCspMediaSrcDomains,
} from '@/constants/platforms/cdn-domains';
import { env } from '@/lib/env-server';
import { takeStorageOrigin } from '@/lib/teleprompter/takes/storage-origin';
import { isDevelopment } from '@/lib/utils/platform-detection/environment';
import { CSP_BASELINE_DIRECTIVES } from './csp-baseline';
import { CSP_REPORT_GROUP, getCspReportUri } from './csp-reporting';
import { isVercelToolbarEnabled } from './vercel-toolbar';

export const SCRIPT_NONCE_HEADER = 'x-nonce';

type BuildCspOptions = {
  nonce: string;
  isDev?: boolean;
  enableToolbar?: boolean;
  allowTestRuntimeRelaxations?: boolean;
};

/**
 * SHA-256 hashes for inline scripts injected by third-party libraries.
 * These scripts run before nonces are available (e.g., preventing FOUC).
 *
 * To regenerate hashes when libraries update:
 * 1. Run the app locally: `pnpm --filter=@jovie/web dev`
 * 2. View page source and find the inline <script> tags
 * 3. Copy the script content (without <script> tags)
 * 4. Generate hash: `echo -n 'script content here' | openssl sha256 -binary | base64`
 * 5. Format as: 'sha256-<hash>'
 *
 * Common causes of CSP violations (JOVIE-WEB-52):
 * - Library version updates changing inline script content
 * - Configuration changes affecting script generation
 */
const INLINE_SCRIPT_HASHES = {
  /**
   * next-themes inline script hashes (v0.4.6), one per ThemeProvider config
   * CoreProviders can emit. The script prevents FOUC by applying the theme
   * class before hydration; its arguments are baked into the script body, so
   * every config needs its own hash. Hashes come from the production-minified
   * bytes (view source on a nonce-bearing route such as /waitlist), not the
   * unminified package script.
   * Shared: attribute='class', storageKey='jovie-theme'.
   */
  nextThemes: [
    // Theme enabled, defaultTheme='dark', enableSystem=true
    "'sha256-72V5U2XTMga8oD2MGpcgPdSLXnks+/+SSDhnTJpROjA='",
    // Theme enabled, defaultTheme='light', enableSystem=true
    "'sha256-zm0H100NPdOWVvvnI87sdTS9zsaC0K6AbychQyhdtE0='",
    // Theme enabled, defaultTheme='system', enableSystem=true
    "'sha256-U8qHNAYVONMkNDz+dKowqI4OkI0neY4A/sKEI0weOO8='",
    // Theme disabled: forcedTheme='dark', defaultTheme='dark', enableSystem=false
    "'sha256-m28SzJyXJXbtlY+lqTklVWkSDAiE0+QMTXjTAQPO5zU='",
  ],

  /**
   * @vercel/analytics inline script hash (locked at v1.6.1)
   * The Analytics component injects an inline script via document.head at runtime.
   * Hash may need updating when @vercel/analytics version changes.
   * package.json range is ^1.5.0 — verify hash after any lockfile update.
   */
  vercelAnalytics: "'sha256-k844ZRfHq5VBCg5bFxVtnBCvPUU7TVV7m1sDHs/cJXk='",
};

/**
 * Pre-computed static CSP directive parts.
 * These are computed once at module load time to avoid repeated string operations.
 * Only the nonce and dev-specific parts are interpolated at runtime.
 */
const STATIC_CSP_PARTS = {
  // Directives that never change
  defaultSrc: "default-src 'self'",
  baseUri: CSP_BASELINE_DIRECTIVES.baseUri,
  objectSrc: CSP_BASELINE_DIRECTIVES.objectSrc,
  frameAncestors: CSP_BASELINE_DIRECTIVES.frameAncestors,
  formAction: "form-action 'self'",
  // Google Fonts (fonts.googleapis.com for the stylesheet, fonts.gstatic.com
  // for the woff2 files) were added for the retired static HTML pitch deck
  // (Manrope + JetBrains Mono — not in the self-hosted font set). The marketing app otherwise uses
  // next/font and self-hosted Geist/DM Sans/Satoshi.
  // Google Identity Services loads its One Tap/button stylesheet from
  // accounts.google.com/gsi/style on /signin and /signup (JOV-4369).
  styleSrc:
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com/gsi/style",
  fontSrc:
    "font-src 'self' data: https://fonts.gstatic.com https://vercel.live https://assets.vercel.com",
  // Pre-computed media-src from canonical media domain registry
  // @see constants/platforms/cdn-domains.ts
  // blob: plays media the page itself holds in memory: a studio take before
  // or without a saved copy, and the length of a picked audio file. Only
  // same-origin script can create a blob: URL (JOV-17833).
  mediaSrc: ["media-src 'self' blob:", ...getCspMediaSrcDomains()].join(' '),

  workerSrc: "worker-src 'self' blob:",
  manifestSrc: "manifest-src 'self'",

  // Pre-computed script-src prefix (before nonce)
  scriptSrcPrefix: "script-src 'self'",
  // Pre-computed script-src suffix (after nonce, excludes dev-only 'unsafe-eval')
  scriptSrcSuffix: [
    ...INLINE_SCRIPT_HASHES.nextThemes,
    INLINE_SCRIPT_HASHES.vercelAnalytics,
    'https://va.vercel-scripts.com',
    'https://vitals.vercel-insights.com',
    'https://vercel.live',
    'https://challenges.cloudflare.com',
    'https://r2.leadsy.ai',
    // Leadsy dynamically injects scripts from this CloudFront domain (JOVIE-WEB-R7)
    'https://ddwl4m2hdecbv.cloudfront.net',
    'https://tag.trovo-tag.com',
    // Google Analytics 4 / gtag.js (JOV-3664)
    'https://www.googletagmanager.com',
    // Meta pixel fbevents.js — browser retargeting pixel on public artist
    // profiles (JOV-5078)
    'https://connect.facebook.net',
    // Google Identity Services (accounts.google.com/gsi/client) — required
    // for Google One Tap / Google sign-in (JOV-4369).
    'https://accounts.google.com',
  ].join(' '),

  // Pre-computed img-src from canonical CDN domain registry
  // @see constants/platforms/cdn-domains.ts
  imgSrc: ["img-src 'self' data: blob:", ...getCspImgSrcDomains()].join(' '),

  // Pre-computed connect-src prefix (excludes dev-only localhost)
  // @see constants/platforms/cdn-domains.ts
  connectSrcBase: [
    "connect-src 'self'",
    ...getCspConnectSrcDomains(),
    'https://api.stripe.com',
    'https://*.ingest.sentry.io',
    'https://*.ingest.us.sentry.io',
    'https://*.sentry.io',
    'https://jov.ie',
    'https://challenges.cloudflare.com',
    'https://vercel.live',
    'wss://ws-us3.pusher.com',
    'https://r2.leadsy.ai',
    'https://wvbknd.leadsy.ai',
    'https://api.instantly.ai',
    // Google OAuth + AI Connector APIs (JOV-2230)
    'https://accounts.google.com',
    'https://oauth2.googleapis.com',
    'https://www.googleapis.com',
    'https://gmail.googleapis.com',
    'https://calendar-pa.clients6.google.com',
    // Google Analytics 4 event collection (JOV-3664)
    'https://www.google-analytics.com',
    'https://analytics.google.com',
    'https://*.google-analytics.com',
    // Meta pixel event beacons (facebook.com/tr) + fbevents.js (JOV-5078)
    'https://www.facebook.com',
    'https://connect.facebook.net',
  ].join(' '),

  // Pre-computed frame-src prefix (excludes dev-only vercel.live)
  frameSrcBase: [
    "frame-src 'self'",
    // Native auth bounce pages launch these registered app protocols in a
    // hidden iframe so the visible fallback page remains available.
    'jovie:',
    'jovie-staging:',
    'jovie-local:',
    'ie.jov.jovie:',
    'https://js.stripe.com',
    'https://checkout.stripe.com',
    'https://challenges.cloudflare.com',
    // Google One Tap renders its prompt in an accounts.google.com iframe
    // (JOV-4369).
    'https://accounts.google.com',
  ].join(' '),
} as const;

/**
 * Builds the array of CSP directives (without report directives).
 * This is the core policy shared by both enforcing and report-only modes.
 *
 * Performance optimized: Static parts are pre-computed at module load time.
 * Only nonce and dev-specific parts are interpolated at runtime.
 */
const buildCspDirectives = ({
  nonce,
  isDev = isDevelopment(),
  // Same predicate as the toolbar plugin in next.config.js: preview deploys
  // or an explicit NEXT_ENABLE_TOOLBAR=1 opt-in. Production must not ship
  // 'unsafe-eval' or a vercel.live frame just because the opt-out is unset.
  enableToolbar = isVercelToolbarEnabled(),
  allowTestRuntimeRelaxations = false,
}: BuildCspOptions): string[] => {
  // 'unsafe-eval' is only needed when @vercel/toolbar is active (its client
  // runtime uses eval()). Nonce-based CSP still prevents script injection.
  const evalDirective =
    enableToolbar || allowTestRuntimeRelaxations ? " 'unsafe-eval'" : '';
  const inlineDirective = allowTestRuntimeRelaxations ? " 'unsafe-inline'" : '';
  const scriptSrc = `${STATIC_CSP_PARTS.scriptSrcPrefix}${inlineDirective} 'nonce-${nonce}'${evalDirective} ${STATIC_CSP_PARTS.scriptSrcSuffix}`;

  // Build connect-src with optional dev localhost
  // Note: localhost:25000 is Turbopack HMR, localhost:25011 is Vercel toolbar
  const connectSrcBase = isDev
    ? `${STATIC_CSP_PARTS.connectSrcBase} http://localhost:25000 http://localhost:25011 ws://localhost:25000`
    : STATIC_CSP_PARTS.connectSrcBase;

  // Studio takes upload to, and play from, this environment's own private
  // storage host. Only that host is allowed, never every R2 account.
  const takesOrigin = takeStorageOrigin(env.TELEPROMPTER_R2_ENDPOINT);
  const withTakes = (directive: string) =>
    takesOrigin ? `${directive} ${takesOrigin}` : directive;
  const connectSrc = withTakes(connectSrcBase);
  const mediaSrc = withTakes(STATIC_CSP_PARTS.mediaSrc);

  // https://vercel.live is needed when the Vercel Toolbar is active
  // for the iframe-based UI (comments, flags panel, etc.)
  const frameSrc = enableToolbar
    ? `${STATIC_CSP_PARTS.frameSrcBase} https://vercel.live`
    : STATIC_CSP_PARTS.frameSrcBase;

  return [
    STATIC_CSP_PARTS.defaultSrc,
    STATIC_CSP_PARTS.baseUri,
    STATIC_CSP_PARTS.objectSrc,
    STATIC_CSP_PARTS.frameAncestors,
    STATIC_CSP_PARTS.formAction,
    scriptSrc,
    STATIC_CSP_PARTS.styleSrc,
    STATIC_CSP_PARTS.imgSrc,
    connectSrc,
    STATIC_CSP_PARTS.fontSrc,
    frameSrc,
    mediaSrc,
    STATIC_CSP_PARTS.workerSrc,
    STATIC_CSP_PARTS.manifestSrc,
  ];
};

/**
 * Builds the enforcing Content-Security-Policy header value.
 * This is the main CSP that blocks resources violating the policy.
 */
export const buildContentSecurityPolicy = (
  options: BuildCspOptions
): string => {
  const directives = buildCspDirectives(options);
  return directives.join('; ');
};

interface BuildCspReportOnlyOptions extends BuildCspOptions {
  /** Pre-computed report URI to avoid duplicate calls to getCspReportUri */
  reportUri?: string | null;
}

/**
 * Builds the Content-Security-Policy-Report-Only header value.
 * This CSP reports violations to Sentry without blocking resources.
 * Useful for monitoring and identifying issues before enforcement.
 */
export const buildContentSecurityPolicyReportOnly = (
  options: BuildCspReportOnlyOptions
): string | null => {
  // Use provided reportUri if explicitly set (including null to disable),
  // otherwise fall back to fetching it
  const reportUri =
    options.reportUri === undefined ? getCspReportUri() : options.reportUri;
  if (!reportUri) {
    // No reporting configured - skip report-only header
    return null;
  }

  const directives = buildCspDirectives(options);

  // Add reporting directives
  directives.push(`report-uri ${reportUri}`, `report-to ${CSP_REPORT_GROUP}`);

  return directives.join('; ');
};

/**
 * Sentry Client Instrumentation - Route-Based SDK Loading
 *
 * This file configures the initialization of Sentry on the client with intelligent
 * SDK variant selection based on the current route:
 *
 * - Public pages (/, /artists, /[username], etc.): Lite SDK for faster LCP
 *   - Core error tracking only (~20-30KB gzipped)
 *   - No Profiling. Replay is added only on the activation funnel
 *     (see lib/sentry/replay-policy.ts); profiles never load it.
 *
 * - Dashboard pages (/app, /account, /billing, etc.): Full SDK with all features
 *   - Session Replay (~40-50KB gzipped)
 *   - Complete debugging capabilities
 *
 * Dynamic imports are used to enable webpack code splitting, ensuring only the
 * necessary SDK variant is loaded for each page.
 *
 * @see https://docs.sentry.io/platforms/javascript/guides/nextjs/
 *
 * PII Collection Notice:
 * When user data collection is enabled, Sentry may collect:
 * - User IP addresses (anonymized via beforeSend)
 * - User IDs (Clerk user IDs only, no emails)
 *
 * This data is used for error debugging and is retained per Sentry's data retention policy.
 * Users can request data deletion via privacy@jov.ie.
 */

import { installFanLinkCapture } from './lib/notifications/fan-link-fragment';
import { getSdkMode, isApiRoute } from './lib/sentry/route-detector';

installFanLinkCapture();

type RouterTransitionStart = (href: string, navigationType: string) => void;

let routerTransitionCapture: RouterTransitionStart | undefined;
let routerTransitionCaptureLoad: Promise<RouterTransitionStart> | undefined;

function loadRouterTransitionCapture() {
  routerTransitionCaptureLoad ??= import('@sentry/nextjs').then(
    ({ captureRouterTransitionStart }) => {
      routerTransitionCapture = captureRouterTransitionStart;
      return captureRouterTransitionStart;
    }
  );
  return routerTransitionCaptureLoad;
}

/**
 * Export the router transition capture for Next.js App Router.
 * This is used by Next.js to track client-side navigation.
 */
export function onRouterTransitionStart(
  ...args: Parameters<RouterTransitionStart>
) {
  if (process.env.NEXT_PUBLIC_CI === 'true') {
    return;
  }

  if (
    typeof globalThis.location === 'undefined' ||
    getSdkMode(globalThis.location.pathname) !== 'full'
  ) {
    return;
  }

  // Sentry reads the transition timestamp when this callback runs. Calling the
  // capture function after awaiting a dynamic import would shorten the first
  // navigation span, so only capture synchronously after the full-route preload
  // has completed. A very early first transition is omitted instead of recorded
  // with a misleading start time.
  routerTransitionCapture?.(...args);
}

/**
 * Initialize Sentry with the appropriate SDK variant based on the current route.
 *
 * This uses dynamic imports to enable code splitting:
 * - Public routes load client-lite.ts (~20-30KB)
 * - Dashboard routes load client-full.ts with Replay (~60-80KB total)
 *
 * The initialization is wrapped in an IIFE to allow async/await while keeping
 * the module synchronously exportable.
 */
(async function initializeSentryClient(): Promise<void> {
  // Skip Sentry in dev — adds bundle overhead with no benefit locally.
  // Cast needed: Next.js narrows NODE_ENV to "production" | "test" in client instrumentation.
  if ((process.env.NODE_ENV as string) !== 'production') {
    return;
  }

  // CI preview health checks should not emit client monitoring traffic.
  if (process.env.NEXT_PUBLIC_CI === 'true') {
    return;
  }

  // Skip initialization if not in a browser environment
  if (typeof window === 'undefined') {
    return;
  }

  // Get the current pathname to determine SDK mode
  const pathname = window.location.pathname;

  // Skip initialization for API routes (handled server-side)
  if (isApiRoute(pathname)) {
    return;
  }

  // Determine which SDK mode to use based on the route
  const sdkMode = getSdkMode(pathname);

  if (sdkMode === 'none') {
    // This shouldn't happen for client routes, but handle gracefully
    return;
  }

  try {
    if (sdkMode === 'full') {
      // Dashboard routes: Load full SDK with Replay
      // Dynamic import enables webpack to create a separate chunk
      // Prime the synchronous router-transition callback before the first
      // dashboard interaction without retaining the SDK on public routes.
      void loadRouterTransitionCapture();
      const { initFullSentryAsync } = await import('./lib/sentry/client-full');
      await initFullSentryAsync();
      // Onboarding/billing buffer replays and flush on triggers; /app keeps
      // the low session rate.
      const { scheduleReplayLink } = await import('./lib/sentry/replay-start');
      scheduleReplayLink(pathname);
    } else {
      // Public routes: Load lite SDK for better LCP
      // Dynamic import enables webpack to create a separate chunk
      const { initLiteSentry } = await import('./lib/sentry/client-lite');
      initLiteSentry();
      // Activation funnel (/start, /claim, auth, /pricing) buffers replays;
      // `/`, profiles and other public pages load no Replay code.
      const { startFunnelReplay } = await import('./lib/sentry/replay-start');
      await startFunnelReplay(pathname);
    }
  } catch (error) {
    // Silently fail Sentry initialization to avoid breaking the app
    // In production, this would be caught by the global error handler
    if ((process.env.NODE_ENV as string) !== 'production') {
      console.error('[Sentry] Failed to initialize SDK:', error);
    }
  }
})();

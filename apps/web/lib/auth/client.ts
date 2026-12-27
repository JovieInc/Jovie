import { oauthProviderClient } from '@better-auth/oauth-provider/client';
import { passkeyClient } from '@better-auth/passkey/client';
import { emailOTPClient, oneTapClient } from 'better-auth/client/plugins';
import { createAuthClient } from 'better-auth/react';
import { absolutePublicUrl } from '@/lib/env-public';

/**
 * Better Auth browser client.
 *
 * INERT until the client-flip commit of the Better Auth migration
 * (docs/auth/better-auth-migration-plan.md, build-order commit ⑦):
 * nothing outside `hooks/useJovieAuth.tsx` may import this module while
 * Clerk is still the live auth provider.
 *
 * Client-safe by construction: no server-only imports, no secrets. The
 * only configuration input is the public Google client id used by the
 * One Tap plugin.
 *
 * Browser calls keep no explicit `baseURL` — the Better Auth handler lives at
 * `/api/auth/[...all]` on the current origin, so the client derives its
 * base URL from `window.location` (same-origin cookies, no CORS). During
 * SSR/prerender there is no window, so a defensively-normalized base URL is
 * passed instead (see `absolutePublicUrl`): a host-only or missing
 * NEXT_PUBLIC_BETTER_AUTH_URL must never abort the production build.
 */

// Read `process.env.NEXT_PUBLIC_*` textually so Next.js can statically
// inline the value into the client bundle. The centralized getter in
// `lib/env-public.ts` does not expose this key yet; the env fan-out is
// owned by the migration's env commit (plan §Env) and this read moves to
// `publicEnv` when that lands.
const googleClientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;

/**
 * Better Auth clients are proxy-backed, so an unknown property can look
 * callable even when its plugin was not mounted. Keep the compile-time env
 * gate explicit instead of treating `authClient.oneTap` presence as proof.
 */
export function isGoogleOneTapConfigured(): boolean {
  return Boolean(googleClientId);
}

/**
 * Plugins:
 * - `emailOTPClient` — email one-time-code sign-in (replaces the Clerk
 *   email-code strategy used by EmailCodeAuthForm).
 * - `oneTapClient` — Google One Tap; only mounted when the public Google
 *   client id is configured so mock/DB-less and test environments never
 *   load the Google Identity Services script path.
 */
export const authClient = createAuthClient({
  // SSR/prerender only: give the client a defensively-normalized base URL so
  // better-auth's own env chain never raw-parses a host-only or missing
  // NEXT_PUBLIC_BETTER_AUTH_URL during page-data collection (that aborts the
  // whole production build on /_not-found). In the browser we keep deriving
  // from window.location (same-origin cookies, no CORS) as designed.
  baseURL:
    typeof window === 'undefined'
      ? absolutePublicUrl(process.env.NEXT_PUBLIC_BETTER_AUTH_URL)
      : undefined,
  // The hydrated auth guard must agree with the server about revocation.
  // Keep the normal session cache everywhere outside the auth entry pages.
  fetchOptions: {
    onRequest(context) {
      if (
        typeof window === 'undefined' ||
        !['/signin', '/signup'].includes(window.location.pathname)
      )
        return;
      const url = new URL(context.url, window.location.origin);
      if (url.pathname === '/api/auth/get-session') {
        url.searchParams.set('disableCookieCache', 'true');
        context.url = url;
      }
    },
  },
  plugins: [
    emailOTPClient(),
    // Admin step-up factor (JOV-4806).
    passkeyClient(),
    // Carries the OAuth provider's signed authorization query through the
    // upstream Apple redirect so the callback can finish the LYB PKCE flow.
    oauthProviderClient(),
    ...(googleClientId
      ? [
          oneTapClient({
            clientId: googleClientId,
            // Plan design row 20: FedCM on. Dismissal cooldown = Google
            // default. The dark-theme spec point applies to button-mode
            // (GsiButtonConfiguration.theme); One Tap prompt chrome is
            // Google-controlled, so no theme config is needed here.
            promptOptions: { fedCM: true },
            // A tap anywhere outside the prompt dismisses it, so it can never
            // hold a person off the form under it.
            cancelOnTapOutside: true,
          }),
        ]
      : []),
  ],
});

// Nanostores unmounts the session atom one second after the last listener
// drops. Vitest then deletes the jsdom `window`, and Better Auth's broadcast
// cleanup throws. Test setup reads this symbol and flushes the idle atom
// while `window` still exists. The write stays inline so product code does
// not import the tests/ helper.
if (process.env.VITEST === 'true') {
  (globalThis as Record<symbol, unknown>)[
    Symbol.for('jovie.vitest.authClient')
  ] = authClient;
}

export type AuthClient = typeof authClient;

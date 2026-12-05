import { APP_ROUTES } from '@/constants/routes';
import type { AuthShellMode } from '@/lib/auth/auth-shell-intent';
import { buildAuthRouteUrl } from '@/lib/auth/build-auth-route-url';
import {
  DESKTOP_RETURN_PARAM,
  sanitizeDesktopReturnRoute,
} from '@/lib/desktop/auth-return';
import {
  MOBILE_RETURN_PARAM,
  sanitizeMobileReturnRoute,
} from '@/lib/mobile/auth-return';

/**
 * Better Auth callback URL — Better Auth completes OAuth at
 * `/api/auth/callback/{provider}` server-side (plan decision 8). The SSO
 * callback pages/handler/routes are deleted; the `errorCallbackURL` is
 * mode-aware so a denied-at-Google lands back on the right auth page with
 * `?error=` for the `SignInOauthErrorBanner` to classify (audit row 19).
 */
export function getAuthShellCallbackUrl(mode: AuthShellMode): string {
  return mode === 'sign-up' ? APP_ROUTES.SIGNUP : APP_ROUTES.SIGNIN;
}

export function getAuthShellErrorCallbackUrl(
  mode: AuthShellMode,
  callbackURL: string,
  searchParams: { get(key: string): string | null }
): string {
  const base = getAuthShellCallbackUrl(mode);
  const errorUrl = new URL(
    buildAuthRouteUrl(base, searchParams),
    'https://jov.ie'
  );
  const desktopReturn = sanitizeDesktopReturnRoute(
    searchParams.get(DESKTOP_RETURN_PARAM)
  );
  const mobileReturn = sanitizeMobileReturnRoute(
    searchParams.get(MOBILE_RETURN_PARAM)
  );
  if (desktopReturn)
    errorUrl.searchParams.set(DESKTOP_RETURN_PARAM, desktopReturn);
  if (mobileReturn)
    errorUrl.searchParams.set(MOBILE_RETURN_PARAM, mobileReturn);
  const callback = new URL(callbackURL, 'https://jov.ie');
  if (callback.pathname === '/auth/callback') {
    const state = callback.searchParams.get('state');
    if (state) errorUrl.searchParams.set('auth_state', state);
  }
  errorUrl.searchParams.set('error', 'oauth_failed');
  return errorUrl.pathname + errorUrl.search;
}

export function getAuthShellNewUserCallbackUrl(): string {
  return APP_ROUTES.START;
}

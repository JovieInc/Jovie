export const CSRF_COOKIE_NAME = 'jovie_csrf';
export const CSRF_HEADER_NAME = 'x-jovie-csrf';

export function isUnsafeMethod(method: string | undefined): boolean {
  switch ((method ?? '').toUpperCase()) {
    case 'POST':
    case 'PUT':
    case 'PATCH':
    case 'DELETE':
      return true;
    default:
      return false;
  }
}

export function getBrowserCsrfToken(): string | null {
  if (typeof document === 'undefined') {
    return null;
  }

  const prefix = `${CSRF_COOKIE_NAME}=`;
  for (const entry of document.cookie.split(';')) {
    const trimmed = entry.trim();
    if (trimmed.startsWith(prefix)) {
      const token = trimmed.slice(prefix.length);
      return token.length > 0 ? token : null;
    }
  }

  return null;
}

export function isSameOriginApiRequest(url: string): boolean {
  const origin = globalThis.location?.origin;
  if (typeof origin !== 'string' || origin.length === 0) {
    return false;
  }

  try {
    const requestUrl = new URL(url, origin);
    return (
      requestUrl.origin === origin && requestUrl.pathname.startsWith('/api/')
    );
  } catch {
    return false;
  }
}

export function shouldAttachCsrfHeader(
  url: string,
  method: string | undefined
): boolean {
  return isUnsafeMethod(method) && isSameOriginApiRequest(url);
}

// ============================================================================
// Server-side cross-site request enforcement (proxy)
// ============================================================================
// The client helpers above attach a token on same-origin fetches. They cannot
// stop a *forged* cross-site request, so the proxy rejects the request itself.
// The gate only inspects requests that already carry a Better Auth session
// cookie: cookie-less callers (Stripe/Resend/Linear/Printful webhooks, cron,
// server-to-server curl) never reach a session and are skipped by construction
// rather than by naming every webhook route.
//
// A request is rejected only on positive cross-site evidence:
//   - `Origin` present and not this app's origin, or
//   - `Sec-Fetch-Site: cross-site`.
// With neither header (server-to-server, curl) the request is allowed, so no
// legitimate non-browser client can be locked out by header absence.

/**
 * Paths that legitimately receive a cookie-bearing unsafe request from a
 * foreign origin. Expected to stay empty; every entry is a hole in the gate,
 * so the count is capped and asserted in the unit tests.
 */
export const CSRF_ORIGIN_EXEMPT_PATHS: readonly string[] = [];

export function isCsrfOriginExemptPath(pathname: string): boolean {
  return CSRF_ORIGIN_EXEMPT_PATHS.some(
    exempt => pathname === exempt || pathname.startsWith(`${exempt}/`)
  );
}

/** Normalizes an origin header to `scheme://host[:port]`, or `null`. */
export function normalizeOrigin(
  value: string | null | undefined
): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    return new URL(trimmed).origin;
  } catch {
    return null;
  }
}

export interface CsrfRequestContext {
  method: string | undefined;
  pathname: string;
  /** True when the request carries a Better Auth session cookie. */
  hasSessionCookie: boolean;
  origin: string | null;
  secFetchSite: string | null;
  /** The origin the request was delivered to. */
  requestOrigin: string;
  /** Additional origins this deployment answers on (`BASE_URL`). */
  allowedOrigins?: readonly string[];
}

function isAllowedOrigin(
  origin: string,
  requestOrigin: string,
  allowedOrigins: readonly string[] | undefined
): boolean {
  const candidates = [requestOrigin, ...(allowedOrigins ?? [])];
  return candidates.some(candidate => normalizeOrigin(candidate) === origin);
}

/**
 * True when the proxy must reject this request as cross-site.
 *
 * Order matters: a safe method or a cookie-less request returns false before
 * any header is inspected, so GET navigation, webhooks and server-to-server
 * traffic are never affected.
 */
export function isCrossSiteUnsafeRequest(ctx: CsrfRequestContext): boolean {
  if (!isUnsafeMethod(ctx.method)) return false;
  if (!ctx.hasSessionCookie) return false;
  if (isCsrfOriginExemptPath(ctx.pathname)) return false;

  if (ctx.secFetchSite?.trim().toLowerCase() === 'cross-site') return true;

  const rawOrigin = ctx.origin?.trim();
  if (!rawOrigin) return false;

  // An unparseable or opaque (`null`) Origin can never be this app.
  const origin = normalizeOrigin(rawOrigin);
  if (!origin) return true;

  return !isAllowedOrigin(origin, ctx.requestOrigin, ctx.allowedOrigins);
}

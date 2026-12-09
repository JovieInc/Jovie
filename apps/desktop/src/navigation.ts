import { isLocalDevSiblingOrigin } from './renderer-recovery';

export type AppEnvironment = 'production' | 'staging' | 'local';

export type UrlDisposition =
  | 'in-app'
  | 'external'
  | 'profile-preview'
  | 'blocked';

export interface UrlDispositionOptions {
  readonly appUrl: string;
  readonly appEnv: AppEnvironment;
  readonly docsUrl?: string;
}

const DEFAULT_DOCS_URL = 'https://docs.jov.ie';

/** External auth provider origins that may be opened in the system browser. */
const AUTH_PROVIDER_ORIGINS = [
  'https://accounts.jov.ie',
  'https://*.clerk.accounts.dev',
] as const;

const IN_APP_ROUTE_PREFIXES = [
  '/account',
  '/app',
  '/artist-selection',
  '/billing',
  '/desktop-auth',
  '/hud',
  '/onboarding',
  '/start',
] as const;

const AUTH_CALLBACK_ROUTE_PREFIXES = [
  '/auth/callback',
  '/auth/native-complete',
  '/auth/native-return',
  '/auth/ios/complete',
  '/app/auth/callback',
  '/signin/sso-callback',
  '/signup/sso-callback',
  '/sign-in/sso-callback',
  '/sign-up/sso-callback',
  '/sso-callback',
] as const;

const SAME_ORIGIN_EXTERNAL_ROUTE_PREFIXES = [
  '/a',
  '/about',
  '/ai',
  '/profile-personalization',
  '/alternatives',
  '/api-versioning',
  '/artist-notifications',
  '/artist-profile',
  '/artist-profiles',
  '/artists',
  '/blog',
  '/brand',
  '/card',
  '/changelog',
  '/claim',
  '/cli',
  '/compare',
  '/demo',
  '/demovideo',
  '/developers',
  '/docs',
  '/download',
  '/drop',
  '/engineering',
  '/go',
  '/instant-merch',
  '/integrations',
  '/investors',
  '/launch',
  '/legal',
  '/new',
  '/out',
  '/p',
  '/pay',
  '/pricing',
  '/product',
  '/proof',
  '/r',
  '/renders',
  '/s',
  '/smart-links',
  '/solutions',
  '/support',
  '/values',
  '/voice',
  '/waitlist',
  '/youtube-thumbnails',
  '/auth/start',
  '/auth/native-complete',
  '/signin',
  '/signup',
  '/sign-in',
  '/sign-up',
  '/sso-callback',
  '/auth/callback',
  '/app/auth/callback',
] as const;

const PUBLIC_PROFILE_RESERVED_ROOT_SEGMENTS = new Set([
  '.well-known',
  '_next',
  'account',
  'actions',
  'admin',
  'api',
  'app',
  'artist-selection',
  'auth',
  'auth-return',
  'billing',
  'clerk',
  'desktop-auth',
  'favicon.ico',
  'go',
  'hud',
  'hud-tv',
  'investor-portal',
  'llms-full.txt',
  'llms.txt',
  'og',
  'onboarding',
  'openapi.json',
  'out',
  'r',
  's',
  'share',
  'signin',
  'sign-in',
  'signup',
  'sign-up',
  'sso-callback',
  'unavailable',
  'waitlist',
  '__clerk',
  ...SAME_ORIGIN_EXTERNAL_ROUTE_PREFIXES.map(prefix => prefix.slice(1)),
]);

const USERNAME_SEGMENT_PATTERN = /^[a-zA-Z][a-zA-Z0-9._-]{1,28}[a-zA-Z0-9]$/;
const PUBLIC_PATH_SEGMENT_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,62}$/;

export function parseUrl(urlString: string): URL | null {
  if (urlString.startsWith('//')) return null;

  try {
    const parsed = new URL(urlString);
    return parsed.username || parsed.password ? null : parsed;
  } catch {
    return null;
  }
}

export function matchesPathPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function getOrigin(urlString: string): string | null {
  return parseUrl(urlString)?.origin ?? null;
}

function hasSafePathname(pathname: string): boolean {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return false;
  }

  return !decoded.includes('\\') && !decoded.includes('//');
}

function isAppOriginUrl(parsed: URL, options: UrlDispositionOptions): boolean {
  const appOrigin = getOrigin(options.appUrl);
  if (!appOrigin) return false;

  const sameOrigin = parsed.origin === appOrigin;
  const localSibling =
    options.appEnv === 'local' &&
    isLocalDevSiblingOrigin(parsed.toString(), options.appUrl);
  if (!sameOrigin && !localSibling) return false;

  return (
    parsed.protocol === 'https:' ||
    (options.appEnv === 'local' && parsed.protocol === 'http:')
  );
}

function isAllowedDocsUrl(
  parsed: URL,
  options: UrlDispositionOptions
): boolean {
  const docsOrigin = getOrigin(options.docsUrl ?? DEFAULT_DOCS_URL);
  return (
    parsed.protocol === 'https:' &&
    parsed.origin === docsOrigin &&
    hasSafePathname(parsed.pathname)
  );
}

export function isAllowedPublicProfilePath(pathname: string): boolean {
  const segments = pathname.split('/').filter(Boolean);
  if (segments.length === 0 || segments.length > 4) return false;

  const [username, ...childSegments] = segments;
  const normalizedUsername = username?.toLowerCase();
  if (
    !username ||
    !normalizedUsername ||
    PUBLIC_PROFILE_RESERVED_ROOT_SEGMENTS.has(normalizedUsername)
  ) {
    return false;
  }

  if (!USERNAME_SEGMENT_PATTERN.test(username)) return false;
  return childSegments.every(segment =>
    PUBLIC_PATH_SEGMENT_PATTERN.test(segment)
  );
}

function isAllowedSameOriginExternalPath(pathname: string): boolean {
  if (!hasSafePathname(pathname)) return false;
  if (pathname === '/') return true;

  if (
    SAME_ORIGIN_EXTERNAL_ROUTE_PREFIXES.some(prefix =>
      matchesPathPrefix(pathname, prefix)
    )
  ) {
    return true;
  }

  return false;
}

export function isAllowedPublicProfileUrl(
  parsed: URL,
  options: UrlDispositionOptions
): boolean {
  return (
    isAppOriginUrl(parsed, options) &&
    hasSafePathname(parsed.pathname) &&
    isAllowedPublicProfilePath(parsed.pathname)
  );
}

export function isAllowedInAppUrl(
  parsed: URL,
  options: UrlDispositionOptions
): boolean {
  if (!isAppOriginUrl(parsed, options)) return false;
  if (!hasSafePathname(parsed.pathname)) return false;

  return (
    IN_APP_ROUTE_PREFIXES.some(prefix =>
      matchesPathPrefix(parsed.pathname, prefix)
    ) ||
    AUTH_CALLBACK_ROUTE_PREFIXES.some(prefix =>
      matchesPathPrefix(parsed.pathname, prefix)
    )
  );
}

export function isAllowedExternalUrl(
  parsed: URL,
  options: UrlDispositionOptions
): boolean {
  if (parsed.protocol === 'mailto:') return true;
  if (isAllowedDocsUrl(parsed, options)) return true;
  if (isAllowedAuthProviderUrl(parsed)) return true;

  return (
    isAppOriginUrl(parsed, options) &&
    isAllowedSameOriginExternalPath(parsed.pathname)
  );
}

function isAllowedAuthProviderUrl(parsed: URL): boolean {
  return AUTH_PROVIDER_ORIGINS.some(origin => {
    if (!origin.includes('*')) return parsed.origin === origin;
    // Wildcard matching for Clerk (and future providers): e.g. https://*.clerk.accounts.dev
    // Match one tenant label only so the bare base domain and multi-label
    // hosts like evil.com.clerk.accounts.dev stay blocked.
    const base = origin.replace(/^https?:\/\/\*\./, '');
    if (parsed.protocol !== 'https:') {
      return false;
    }
    if (parsed.port && parsed.port !== '443') {
      return false;
    }
    if (!parsed.hostname.endsWith(`.${base}`)) return false;

    const tenantLabel = parsed.hostname.slice(0, -(base.length + 1));
    return tenantLabel.length > 0 && !tenantLabel.includes('.');
  });
}

export function getUrlDisposition(
  urlString: string,
  options: UrlDispositionOptions
): UrlDisposition {
  const parsed = parseUrl(urlString);
  if (!parsed) return 'blocked';
  if (isAllowedInAppUrl(parsed, options)) return 'in-app';
  if (isAllowedPublicProfileUrl(parsed, options)) return 'profile-preview';
  if (isAllowedExternalUrl(parsed, options)) return 'external';
  return 'blocked';
}

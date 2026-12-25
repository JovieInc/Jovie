import { APP_ROUTES } from '@/constants/routes';

/**
 * Public URL decisions for GSC recovery.
 *
 * Keep this table exact-path and small. Do not invent marketing pages here.
 * /product is DESIGN_READY — Drive is shipping the real marketing route.
 * /you and /u temporarily redirect to /claim (307) until the parked claim
 * page replaces them. Both handles are reserved.
 * Root /music and /shows are 410 only; profile paths stay /{username}/music|shows.
 */

export type PublicUrlOwner = 'web' | 'summer';

export type PublicUrlPolicyEntry =
  | {
      readonly path: string;
      readonly action: 'redirect';
      readonly destination: string;
      readonly status: 301 | 307 | 308;
      readonly owner: PublicUrlOwner;
      readonly note: string;
    }
  | {
      readonly path: string;
      readonly action: 'gone';
      readonly status: 410;
      readonly owner: PublicUrlOwner;
      readonly note: string;
    }
  | {
      readonly path: string;
      readonly action: 'hold' | 'shipping';
      readonly owner: PublicUrlOwner;
      readonly note: string;
    };

export const PUBLIC_URL_POLICY = [
  {
    path: '/privacy',
    action: 'redirect',
    destination: APP_ROUTES.LEGAL_PRIVACY,
    status: 308,
    owner: 'web',
    note: 'Legacy legal alias. Keep the permanent hop; sitemap lists /legal/privacy.',
  },
  {
    path: '/terms',
    action: 'redirect',
    destination: APP_ROUTES.LEGAL_TERMS,
    status: 308,
    owner: 'web',
    note: 'Legacy legal alias. Keep the permanent hop; sitemap lists /legal/terms.',
  },
  {
    path: '/cookies',
    action: 'redirect',
    destination: APP_ROUTES.LEGAL_COOKIES,
    status: 308,
    owner: 'web',
    note: 'Legacy legal alias. Keep the permanent hop; sitemap lists /legal/cookies.',
  },
  {
    path: '/sign-up',
    action: 'redirect',
    destination: APP_ROUTES.SIGNUP,
    status: 308,
    owner: 'web',
    note: 'Hyphenated auth alias.',
  },
  {
    path: '/sign-in',
    action: 'redirect',
    destination: APP_ROUTES.SIGNIN,
    status: 308,
    owner: 'web',
    note: 'Hyphenated auth alias.',
  },
  {
    path: '/login',
    action: 'redirect',
    destination: APP_ROUTES.SIGNIN,
    status: 308,
    owner: 'web',
    note: 'Proxy-owned legacy auth alias (JOV-3054).',
  },
  {
    path: '/request-access',
    action: 'redirect',
    destination: APP_ROUTES.START,
    status: 308,
    owner: 'web',
    note: 'Proxy-owned legacy onboarding alias (JOV-3054).',
  },
  {
    path: '/tips',
    action: 'redirect',
    destination: APP_ROUTES.PAY,
    status: 308,
    owner: 'web',
    note: 'Retired tipping landing page.',
  },
  {
    path: '/solutions',
    action: 'redirect',
    destination: APP_ROUTES.SOLUTIONS_ARTISTS,
    status: 308,
    owner: 'web',
    note: 'No /solutions index page ships; redirect to the live solutions route instead of resolving as an unclaimed profile handle.',
  },
  {
    path: '/product',
    action: 'shipping',
    owner: 'web',
    note: 'DESIGN_READY 2026-09-17 ~12:10 PT. Drive is shipping the Pen→code marketing route (bc-3b4d93ba). Hero lock: Be found. Be understood. + jov.ie/you claim card. Do not 410 or reserve.',
  },
  {
    path: '/music',
    action: 'gone',
    status: 410,
    owner: 'web',
    note: 'Root /music is not a marketing route. Profile mode lives at /{username}/music.',
  },
  {
    path: '/shows',
    action: 'gone',
    status: 410,
    owner: 'web',
    note: 'Root /shows only. Profile shows/events stay at /{username}/shows. Aligns with #17942.',
  },
  {
    path: '/you',
    action: 'redirect',
    destination: APP_ROUTES.CLAIM,
    status: 307,
    owner: 'web',
    note: 'Temporary claim alias (JOV-17949). Any capitalisation, query string kept. Reserve the handle.',
  },
  {
    path: '/u',
    action: 'redirect',
    destination: APP_ROUTES.CLAIM,
    status: 307,
    owner: 'web',
    note: 'Temporary claim alias (JOV-17949). Any capitalisation, query string kept. Reserve the handle.',
  },
] as const satisfies readonly PublicUrlPolicyEntry[];

export function normalizePublicPolicyPath(pathname: string): string {
  const normalized = pathname.split(/[?#]/u)[0]?.replace(/\/+$/u, '') ?? '';
  return (normalized === '' ? '/' : normalized).toLowerCase();
}

export function getPublicUrlPolicyEntry(
  pathname: string
): (typeof PUBLIC_URL_POLICY)[number] | undefined {
  const path = normalizePublicPolicyPath(pathname);
  return PUBLIC_URL_POLICY.find(entry => entry.path === path);
}

export function resolvePublicUrlGone(pathname: string): boolean {
  return getPublicUrlPolicyEntry(pathname)?.action === 'gone';
}

export function getSitemapExcludedPublicPaths(): readonly string[] {
  return PUBLIC_URL_POLICY.filter(
    entry => entry.action === 'redirect' || entry.action === 'gone'
  ).map(entry => entry.path);
}

export function getGoneReservedHandles(): readonly string[] {
  return PUBLIC_URL_POLICY.filter(entry => entry.action === 'gone').map(entry =>
    entry.path.slice(1)
  );
}

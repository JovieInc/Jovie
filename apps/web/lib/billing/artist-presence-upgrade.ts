import { APP_ROUTES } from '@/constants/routes';
import { sanitizeRedirectUrl } from '@/lib/auth/constants';
import type { PricingOption } from '@/lib/queries/usePricingOptionsQuery';
import type { PriceLockView } from './price-lock-view';
import { resolveLockedPrice } from './price-versions';

/** Only use a validated, unambiguous price for the current monthly offer. */
export function getArtistPresenceMonthlyPrice(
  options: readonly PricingOption[],
  lock?: PriceLockView | null
): string | undefined {
  const locked = lock?.month;
  if (locked && !locked.priceId) return undefined;
  const expected =
    locked ?? resolveLockedPrice({ lock: null, interval: 'month' });
  if (!expected) return undefined;
  const matches = new Set(
    options
      .filter(
        option =>
          option.plan === 'pro' &&
          (!locked || option.priceId === locked.priceId) &&
          option.amount === expected.amountCents &&
          option.currency.toLowerCase() === expected.currency &&
          (option.interval === expected.interval ||
            option.interval === 'monthly') &&
          option.priceId.trim().length > 0
      )
      .map(option => option.priceId)
  );
  return matches.size === 1 ? [...matches][0] : undefined;
}

const CHAT_THREAD_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function checkoutChatThreadHref(id: unknown): string | null {
  return typeof id === 'string' && CHAT_THREAD_ID_PATTERN.test(id)
    ? `${APP_ROUTES.CHAT}/${id}`
    : null;
}

export function checkoutChatThreadId(returnTo: string): string | null {
  const pathname = returnTo.split('?')[0];
  const id = pathname.slice(APP_ROUTES.CHAT.length + 1);
  return pathname === checkoutChatThreadHref(id) ? id : null;
}

/** A checkout return only navigates; normal server entitlements still gate access. */
export function normalizeUpgradeReturnTo(raw: unknown): string {
  const safe = typeof raw === 'string' ? sanitizeRedirectUrl(raw) : null;
  if (!safe) return APP_ROUTES.DASHBOARD;
  const parsed = new URL(safe, 'https://jovie.invalid');
  if (
    parsed.pathname !== APP_ROUTES.BILLING &&
    parsed.pathname !== APP_ROUTES.DASHBOARD &&
    !parsed.pathname.startsWith(`${APP_ROUTES.DASHBOARD}/`)
  )
    return APP_ROUTES.DASHBOARD;
  return parsed.pathname + parsed.search;
}

export function upgradeOfferHref(path: string): string {
  const query = new URLSearchParams({
    source: 'intent',
    plan: 'pro',
    interval: 'month',
    returnTo: normalizeUpgradeReturnTo(path),
  });
  return `${APP_ROUTES.ONBOARDING_CHECKOUT}?${query}`;
}

/** Preserve onboarding resume URLs while allowing signed-in upgrade destinations. */
export function isAppUpgradeReturn(raw: unknown): raw is string {
  if (typeof raw !== 'string' || !raw.startsWith('/')) return false;
  const [path, query] = raw.split('?');
  if (
    path === APP_ROUTES.CHAT &&
    new URLSearchParams(query).get('from') === 'onboarding'
  )
    return false;
  return (
    path === APP_ROUTES.BILLING ||
    path === APP_ROUTES.DASHBOARD ||
    path.startsWith(`${APP_ROUTES.DASHBOARD}/`)
  );
}

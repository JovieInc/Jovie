import { APP_ROUTES } from '@/constants/routes';

/**
 * The upgrade offer page, coming back to `path` afterwards. The account menu loads this
 * on every app page, so it imports nothing but routes: the page itself checks
 * `returnTo` (see `normalizeUpgradeReturnTo`) before it goes anywhere.
 */
export function upgradeOfferHref(path: string): string {
  const query = new URLSearchParams({
    source: 'intent',
    plan: 'pro',
    interval: 'month',
    returnTo: /^\/app(?:[/?]|$)/.test(path) ? path : APP_ROUTES.DASHBOARD,
  });
  return `${APP_ROUTES.ONBOARDING_CHECKOUT}?${query}`;
}

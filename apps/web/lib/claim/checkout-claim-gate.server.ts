import 'server-only';

import { APP_ROUTES } from '@/constants/routes';
import { CLAIM_CHECKOUT_HREF, claimStateHref } from './artist-offer-claim';
import { readCheckoutClaimState } from './checkout-claim-state.server';

/**
 * Where a buyer must go instead of Stripe, or null when they may pay. Every
 * purchase passes here, so no button can skip the claim terms or sell to an
 * artist we turned down. An unreadable claim throws, so checkout fails closed.
 */
export async function checkoutClaimDetour(input: {
  readonly appUserId: string;
  readonly termsShown: boolean;
  readonly youtubeThumbnails: boolean;
  readonly returnTo: string;
}): Promise<string | null> {
  const state = await readCheckoutClaimState(input.appUserId);
  if (state === 'turned_down') return claimStateHref('turned_down');
  if (state === 'clear' || input.termsShown) return null;
  return input.youtubeThumbnails
    ? `${APP_ROUTES.BILLING}/youtube-thumbnails`
    : `${CLAIM_CHECKOUT_HREF}&returnTo=${encodeURIComponent(input.returnTo)}`;
}

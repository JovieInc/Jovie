import {
  getPublicPriceClaim,
  PRO_TRIAL_DURATION_DAYS,
} from '@/lib/billing/offer-truth';
import { requireClaim } from './claims';
import { OFFER } from './offer';

/** Free profile entry only. A paid checkout cannot make these promises. */
export function getProfileEntryOffer() {
  const free = getPublicPriceClaim('free');
  const pro = getPublicPriceClaim('pro');
  requireClaim('trial.no_card');
  requireClaim('trial.ends_to_free');
  if (
    free.priceUsd !== 0 ||
    OFFER.plans.free.profileLifetime !== 'forever' ||
    pro.cadence !== '/mo' ||
    OFFER.trial.days !== PRO_TRIAL_DURATION_DAYS
  ) {
    throw new Error('Profile entry copy does not match the current offer.');
  }
  const duration =
    PRO_TRIAL_DURATION_DAYS === 14
      ? 'two weeks'
      : `${PRO_TRIAL_DURATION_DAYS} days`;
  return {
    note: `${free.displayName}. No card.`,
    title: 'It’s free,\nand it stays free.',
    support: `Pro is ${pro.priceLabel} a month if you want more.\nYour first ${duration} include it, with no card.`,
  };
}

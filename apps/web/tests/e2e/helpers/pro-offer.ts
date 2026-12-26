/** The paid offer as specs assert it, read from the one price source. */
import { ARTIST_VISIBILITY_OFFER, toCents } from '@/lib/config/plan-prices';

const { displayName, monthlyUsd } = ARTIST_VISIBILITY_OFFER.pro;

export const PRO_NAME = displayName;
export const PRO_AMOUNT_CENTS = toCents(monthlyUsd);
export const PRO_AMOUNT = `$${monthlyUsd}`;
export const PRO_PRICE = `${PRO_AMOUNT}/mo`;
export const PRO_CTA = `Start ${PRO_NAME}, ${PRO_PRICE}`;

import { BASE_URL } from '@/constants/app';
import { APP_ROUTES } from '@/constants/routes';
import { LISTING } from './listing';

export const MARKETPLACE_LISTINGS_PATH = `${APP_ROUTES.DEVELOPERS_AGENTS}#marketplace-listings`;
export const MARKETPLACE_OFFERS_PATH = `${APP_ROUTES.DEVELOPERS_AGENTS}/offers.json`;

// These are repository-prepared listings. Provider publication is a separate
// state and requires a verified provider listing URL before it can be advertised.
export const MARKETPLACE_OFFERS = {
  schemaVersion: 1,
  name: LISTING.name,
  description: LISTING.oneLiner,
  publisher: LISTING.company,
  url: `${BASE_URL}${MARKETPLACE_LISTINGS_PATH}`,
  documentationUrl: LISTING.docsUrl,
  listings: LISTING.assistants.map(platform => ({
    platform,
    status: 'prepared' as const,
  })),
};

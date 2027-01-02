import { APP_ROUTES } from '@/constants/routes';
import { AUDIENCE_GROWTH_DAYS } from '@/lib/audience/overview';

/**
 * Public copy for /product/link-analytics.
 * A smart link records each click, the provider that received it, and the time.
 */
export const LINK_ANALYTICS_COPY = {
  seo: {
    title: 'Link analytics',
    description:
      'A smart link records each click, the provider that received it, and the time. The panel lists the all-time total, the last seven days, and the provider with the most clicks.',
  },
  headline: 'See the app your listeners pick.',
  support: 'This week, and since the day it went up.',
  share: {
    title: 'A link for every post.',
    support: 'Copy a link for your Story, bio or post.',
  },
  qr: {
    title: 'Even on paper.',
    support:
      'Put a code on the merch table so listeners can open your smart link.',
    path: APP_ROUTES.PRODUCT_LINK_ANALYTICS,
  },
  audience: {
    title: 'Watch it add up.',
    support: `Your audience today, and how many first visited in the last ${AUDIENCE_GROWTH_DAYS} days.`,
  },
  close: {
    title: 'Know what worked.',
    support: 'It starts with your first smart link.',
  },
} as const;

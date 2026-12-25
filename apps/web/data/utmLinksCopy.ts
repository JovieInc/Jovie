import { APP_ROUTES } from '@/constants/routes';

export const UTM_LINKS_COPY = {
  seo: {
    title: 'UTM links',
    description:
      'A tracked link keeps the same destination and adds source, medium, campaign, term, and content.',
  },
  headline: 'UTM links',
  support:
    'A tracked link keeps the same destination and adds source, medium, campaign, term, and content.',
  links: [
    { href: APP_ROUTES.PRODUCT, label: 'Product' },
    { href: APP_ROUTES.SMART_LINKS, label: 'Smart Links' },
    { href: APP_ROUTES.PRICING, label: 'Pricing' },
    { href: APP_ROUTES.PRODUCT_LINK_ANALYTICS, label: 'Link analytics' },
  ],
} as const;

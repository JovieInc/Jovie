import { APP_ROUTES } from '@/constants/routes';
import { FEATURE_DEMO_RELEASE } from '@/data/marketing/featureDemoRelease';

/**
 * Deterministic release and track codes for the live field on /product/isrc,
 * on the shared demo release. Demo codes, not registered to a real recording.
 */
export const ISRC_FIXTURE = {
  releaseTitle: FEATURE_DEMO_RELEASE.title,
  primaryIsrc: 'QZIVO2600014',
  tracks: [
    { title: `${FEATURE_DEMO_RELEASE.title} (Edit)`, isrc: 'QZIVO2600015' },
  ],
} as const;

export const ISRC_COPY = {
  seo: {
    title: 'ISRC',
    description:
      'A release stores one primary ISRC. Each track stores its own. The field strips separators and uppercases the rest. It accepts the code only when it is two letters, three letters or digits, then seven digits.',
  },
  headline: 'ISRC',
  support:
    'A release stores one primary ISRC. Each track stores its own. The field strips separators and uppercases the rest. It accepts the code only when it is two letters, three letters or digits, then seven digits.',
  links: [
    { href: APP_ROUTES.PRODUCT, label: 'Product' },
    { href: APP_ROUTES.SMART_LINKS, label: 'Smart Links' },
    { href: APP_ROUTES.PRICING, label: 'Pricing' },
  ],
} as const;

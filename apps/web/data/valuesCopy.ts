import { APP_ROUTES } from '@/constants/routes';

/**
 * /values copy — company operating principles (Tim, 2026-11-30).
 * gbrain-unavailable: drafted from design-push register; not a timwhite.co transcription.
 */
export const VALUES_COPY = {
  eyebrow: 'Values',
  headline: 'How we build Jovie',
  metadataTitle: 'Values',
  metadataDescription:
    'Seven principles Jovie uses to ship product, marketing, and infrastructure: truth in the pixels, one bottleneck, measure then claim, and more.',
  openGraphDescription:
    'The principles that guide how Jovie ships product and marketing.',
  keywords: ['Jovie', 'Jovie values', 'company values', 'how Jovie works'],
  intro:
    'These are the commitments we use when tradeoffs show up. Each line is the rule; the faded line is what it means in practice.',
  items: [
    {
      id: 'bleed',
      title: 'Bleed at the edge',
      detail: 'Ship on models and tooling days before the market expects it.',
    },
    {
      id: 'truth',
      title: 'Truth in the pixels',
      detail: 'Marketing shows real product captures, not plausible fiction.',
    },
    {
      id: 'bottleneck',
      title: 'One bottleneck',
      detail: 'Improve only what limits customer throughput this week.',
    },
    {
      id: 'measure',
      title: 'Measure, then claim',
      detail: 'If we cannot verify it on a served build, we do not say it.',
    },
    {
      id: 'creator',
      title: 'For any creator',
      detail:
        'The homepage speaks to everyone; audience pages carry the segment.',
    },
    {
      id: 'propagate',
      title: 'Correct once, propagate',
      detail: 'Fix the shared pattern so the fleet inherits the win.',
    },
    {
      id: 'game',
      title: 'Stay in the game',
      detail:
        'Pace and clarity beat heroics; protect the people doing the work.',
    },
  ],
  related: {
    label: 'Related',
    links: [
      { label: 'About', href: APP_ROUTES.ABOUT },
      { label: 'Product', href: APP_ROUTES.PRODUCT },
      { label: 'Pricing', href: APP_ROUTES.PRICING },
      { label: 'Support', href: APP_ROUTES.SUPPORT },
    ],
  },
} as const;

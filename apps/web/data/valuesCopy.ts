import { APP_ROUTES } from '@/constants/routes';

/**
 * /values — creator-outcome proof (JOV-17100, canon wont.politics).
 * Public marketing describes what creators achieve, not company operating principles.
 */
export const VALUES_COPY = {
  eyebrow: 'Outcomes',
  headline: 'What your profile moves people to do',
  metadataTitle: 'Creator outcomes',
  metadataDescription:
    'The actions a Jovie profile is built to drive: listen, show up, support, stay close, and one link everywhere.',
  openGraphDescription:
    'Creator outcomes on every public profile: listen, tickets, support, and permissioned contact.',
  keywords: [
    'creator outcomes',
    'profile outcomes',
    'public profile',
    'audience actions',
  ],
  intro:
    'We talk about making creators successful. Each row is an outcome your profile should produce; the line below is how that shows up in the product you can open today.',
  items: [
    {
      id: 'listen',
      title: 'Listen',
      detail:
        'Put the right release or alert in front of people without a pile of competing links.',
    },
    {
      id: 'show-up',
      title: 'Show up',
      detail:
        'Surface the event that matters with nearby dates, saved venues, and a clear ticket path.',
    },
    {
      id: 'support',
      title: 'Support',
      detail:
        'Turn a ready-to-pay moment into native support on the profile, not a detour.',
    },
    {
      id: 'stay-close',
      title: 'Stay close',
      detail:
        'Capture permissioned contact when someone listens, signs up, or supports so the relationship can continue.',
    },
    {
      id: 'one-link',
      title: 'One link everywhere',
      detail:
        'Bio, QR, story, and release post can all point to the same profile link.',
    },
    {
      id: 'share-proof',
      title: 'Show real product',
      detail:
        'The profile and the site use the same captures, so what you read is what visitors open.',
    },
  ],
  related: {
    label: 'See it in the product',
    links: [
      { label: 'Profile gallery', href: APP_ROUTES.ARTIST_PROFILES },
      { label: 'Product', href: APP_ROUTES.PRODUCT },
      { label: 'Pricing', href: APP_ROUTES.PRICING },
      { label: 'About', href: APP_ROUTES.ABOUT },
    ],
  },
} as const;

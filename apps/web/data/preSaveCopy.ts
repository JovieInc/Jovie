import { APP_ROUTES } from '@/constants/routes';
import { FEATURE_DEMO_RELEASE } from '@/data/marketing/featureDemoRelease';

export const PRE_SAVE_FIXTURE = {
  releaseTitle: FEATURE_DEMO_RELEASE.title,
} as const;

const DEMO_RELEASE_LEAD_DAYS = 21;
const DEMO_RELEASE_HOUR_UTC = 16;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Demo release date for the live countdown on /product/pre-save: three weeks
 * out at 16:00 UTC. Anchored to the UTC day start so server and client agree
 * within a day and the countdown never reads as years away.
 */
export function getPreSaveReleaseAt(now: Date = new Date()): string {
  const dayStart = Math.floor(now.getTime() / DAY_MS) * DAY_MS;
  return new Date(
    dayStart +
      DEMO_RELEASE_LEAD_DAYS * DAY_MS +
      DEMO_RELEASE_HOUR_UTC * 60 * 60 * 1000
  ).toISOString();
}

export const PRE_SAVE_COPY = {
  seo: {
    title: 'Pre-save and Countdown Pages',
    description:
      'Your release page counts down to the day, and listeners can sign up for updates while they wait. The same link becomes the place to listen once the release is out.',
  },
  headline: 'Count down to release day.',
  // Truth contract: Jovie runs no native Spotify or Apple Music pre-save and
  // release-day sends are off, so this page promises neither. A sign-up is
  // to Jovie: the creator sees an email only when that person shares it.
  support:
    'Your release page counts down to the day. Listeners can sign up for updates while they wait, and the same link plays it once it’s out. Nothing is saved to their Spotify or Apple Music library.',
  links: [
    { href: APP_ROUTES.PRODUCT, label: 'Product' },
    { href: APP_ROUTES.SMART_LINKS, label: 'Smart Links' },
    { href: APP_ROUTES.PRICING, label: 'Pricing' },
  ],
} as const;

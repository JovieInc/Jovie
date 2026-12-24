import { APP_ROUTES } from '@/constants/routes';

const DAY_MS = 24 * 60 * 60 * 1000;
const DEMO_RELEASE_LEAD_DAYS = 28;
const DEMO_REVEAL_LEAD_DAYS = 14;

function isoDay(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
}

/**
 * Example dates for the live fields on /product/release-scheduling, worked
 * out from today so they are always ahead: the release four weeks out and
 * the reveal two weeks before it. Anchored to the UTC day, as pre-save does.
 */
export function getReleaseSchedulingFixture(now: Date = new Date()): {
  readonly releaseDate: string;
  readonly revealDate: string;
} {
  const dayStart = Math.floor(now.getTime() / DAY_MS) * DAY_MS;
  return {
    releaseDate: isoDay(dayStart + DEMO_RELEASE_LEAD_DAYS * DAY_MS),
    revealDate: isoDay(dayStart + DEMO_REVEAL_LEAD_DAYS * DAY_MS),
  };
}

/**
 * Public copy for /product/release-scheduling.
 * A future release date is stored as scheduled.
 * A blank reveal date stays off the public profile until release day.
 * Once the reveal date has passed, the public page counts down.
 */
export const RELEASE_SCHEDULING_COPY = {
  seo: {
    title: 'Release scheduling',
    description:
      'A future release date is stored as scheduled. Leave the reveal date blank to keep the page off the public profile until release day. After the reveal date, the page counts down to release.',
  },
  headline: 'Release scheduling',
  support:
    'A future release date is stored as scheduled. Leave the reveal date blank to keep the page off the public profile until release day. After the reveal date, the page counts down to release.',
  fields: {
    releaseDate: 'Release Date',
    revealDate: 'Reveal Date',
    revealHelp:
      'Leave blank to keep this off the public profile until release day.',
  },
  links: [
    { href: APP_ROUTES.PRODUCT, label: 'Product' },
    { href: APP_ROUTES.SMART_LINKS, label: 'Smart Links' },
    { href: APP_ROUTES.PRICING, label: 'Pricing' },
  ],
} as const;

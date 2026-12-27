import { HOMEPAGE_EDITORIAL_COPY } from '@/data/homepageEditorialCopy';
import { requireClaim } from '@/lib/billing/offer/claims';

/** /pricing route metadata copy (copy-in-data; JOV-17661). */

export const PRICING_PAGE_COPY = {
  metadataTitle: 'Pricing',
  metadataDescription:
    'Jovie pricing for your profile, smart links, and audience.',
} as const;

// Paid benefits only. Artists keep and download their list on every plan.
const benefits = [
  [
    'A countdown page before each release.',
    'People join your list while they wait.',
  ],
  ['The first week of every release.', `${HOMEPAGE_EDITORIAL_COPY.musicApps}.`],
  ['A verified badge.', 'Once we’ve checked it’s you.'],
];

export function pricingStory(
  plan: string,
  price: string,
  trialDays: number,
  cadence: string
) {
  return {
    headline:
      trialDays === 14
        ? `Two weeks of ${plan}, free.`
        : `${trialDays} days of ${plan}, free.`,
    keep: `Keep it for ${price} ${cadence}.`,
    fallback: 'If you don’t, you keep your page and your list, free.',
    start: 'Start Free',
    ready: 'Ready now?',
    buy: `Get ${plan} today`,
    benefits,
    countdown: {
      title: 'People join before it’s out.',
      body: 'Share the countdown, and start release day with a list.',
    },
    alt: 'Paper Satellites by Ivo Lindqvist with a release countdown and Get Updates button',
    results: {
      title: 'Know which app to post.',
      body: requireClaim('pro.release_results'),
    },
    report: 'Release results',
    closing: ['Start with', 'your next release.'],
  } as const;
}

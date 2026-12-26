import { getPublicPriceClaim } from '@/lib/billing/offer-truth';

const free = getPublicPriceClaim('free');
const pro = getPublicPriceClaim('pro');

if (free.priceUsd !== 0) {
  throw new Error('The claim page free line requires the free offer.');
}

export const CLAIM_YOU_COPY = {
  hero: {
    heading: 'Claim your profile.',
    body: 'Find your artist on Spotify,\nand your releases come with you.',
    note: `${free.displayName}. No card.`,
  },
  release: {
    heading: 'Every release gets\nits own link.',
    body: 'Send it to anyone.\nIt opens in the music app they pick.',
  },
  signup: {
    heading: 'Keep the people\nwho visit.',
    body: 'They leave an email\nand join your audience.',
  },
  close: {
    heading: "It's free,\nand it stays free.",
    body: `Pro is ${pro.priceLabel} a month if you want more.\nYour first two weeks include it, with no card.`,
  },
  login: 'Log in',
  privacy: 'Privacy',
  terms: 'Terms',
} as const;

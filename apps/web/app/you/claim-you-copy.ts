import { getPublicPriceClaim } from '@/lib/billing/offer-truth';

const free = getPublicPriceClaim('free');
const pro = getPublicPriceClaim('pro');

if (free.priceUsd !== 0) {
  throw new Error('The claim page free line requires the free offer.');
}

export const CLAIM_YOU_COPY = {
  hero: {
    title: 'Claim your profile.',
    support: 'Find your artist on Spotify,\nand your releases come with you.',
    note: `${free.displayName}. No card.`,
  },
  release: {
    title: 'Every release gets\nits own link.',
    support: 'Send it to anyone.\nIt opens in the music app they pick.',
  },
  signup: {
    title: 'Keep the people\nwho visit.',
    support: 'They leave an email\nand join your audience.',
  },
  close: {
    title: "It's free,\nand it stays free.",
    support: `Pro is ${pro.priceLabel} a month if you want more.\nYour first two weeks include it, with no card.`,
  },
  login: 'Log in',
  privacy: 'Privacy',
  terms: 'Terms',
} as const;

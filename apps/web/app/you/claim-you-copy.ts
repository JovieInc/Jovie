import { getPublicPriceClaim } from '@/lib/billing/offer-truth';

const FREE_CLAIM = getPublicPriceClaim('free');

if (FREE_CLAIM.priceUsd !== 0) {
  throw new Error('The claim page free line requires the free offer.');
}

export const CLAIM_YOU_COPY = {
  hero: {
    heading: 'Claim your profile.',
    body: 'Find your artist on Spotify, and your releases come with you.',
    bodyPhone: 'Find your artist on Spotify.',
  },
  signup: {
    heading: 'People sign up on your profile.',
    body: 'They leave an email and join your audience. You see how many.',
  },
  release: {
    heading: 'Every release gets its own link.',
    body: 'Send one link. Jovie remembers which app each person uses.',
  },
  close: {
    heading: "Your name's on it.",
    body: `Your profile stays ${FREE_CLAIM.displayName.toLowerCase()}.`,
  },
  login: 'Log in',
  privacy: 'Privacy',
  terms: 'Terms',
} as const;

export const CLAIM_YOU_SCREENSHOTS = {
  profile: 'demo-artist-profile-release-mobile',
  signup: 'demo-artist-profile-signup-mobile',
  release: 'release-landing-mobile',
} as const;

export const CLAIM_YOU_BACKDROPS = {
  hero: '/img/claim-page/white-building-blur.webp?v=3',
  close: '/img/claim-page/night-ferry-blur.webp?v=3',
  signup: '/img/claim-page/signup-glow.webp?v=3',
  release: '/img/claim-page/release-glow.webp?v=3',
} as const;

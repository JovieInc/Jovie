import { getProfileEntryOffer } from '@/lib/billing/offer/profile';

const { note, ...close } = getProfileEntryOffer();

export const CLAIM_YOU_COPY = {
  hero: {
    title: 'Claim your profile.',
    support: 'Find your artist on Spotify,\nand your releases come with you.',
    note,
  },
  release: {
    title: 'Every release gets\nits own link.',
    support: 'Send it to anyone.\nIt opens in the music app they pick.',
  },
  signup: {
    title: 'Keep the people\nwho visit.',
    support: 'They leave an email\nand join your audience.',
  },
  close,
  login: 'Log in',
  privacy: 'Privacy',
  terms: 'Terms',
} as const;

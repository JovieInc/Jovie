import { getLimit, getPlanDisplayName } from '@/lib/entitlements/registry';
export const CLAIM_PROFILE = 'Claim your profile';

export const ABOUT_STORY = {
  opening: 'Jovie gives people who make things a page of their own.',
  profile: {
    title: 'What people see.',
    support: 'Your work first, then your shows and how to reach you.',
  },
  ownership: {
    title: 'A place you own.',
    support: 'Your page stays at your own address.',
  },
  location: 'Made in Los Angeles.',
  contact: 'Write to us.',
  email: 'Send an Email',
  close: { title: 'Claim your name.', support: 'Your profile is free.' },
} as const;

export const ASK_STORY = {
  title: 'Just ask.',
  support: 'A bio or a pitch, from one sentence.',
  plan: `Drafting comes with ${getPlanDisplayName('pro')}.`,
  thread: 'Night Ferry pitch',
  composer: 'Ask Jovie',
  prompt: 'A short pitch for Night Ferry, please.',
  draft:
    'On Night Ferry, Ivo Lindqvist pairs a steady pulse with synths that drift in and out like lights across the water.',
  followUp: 'Shorter.',
  revision: 'Night Ferry pairs a steady pulse with drifting synths.',
  // The dated, released entries in lib/demo-artist-releases.ts.
  releases: [
    {
      label: 'Slow Weather',
      cover: 'rainy-window',
      subtitle: 'Album, September 12',
    },
    {
      label: 'Night Ferry',
      cover: 'night-ferry',
      subtitle: 'Single, December 12',
    },
    { label: 'Glass Coast', cover: 'glass-coast', subtitle: 'EP, June 19' },
  ],
  catalog: {
    title: 'It already knows your work.',
    support: '',
  },
  reviewDraft:
    'Ivo Lindqvist builds songs around drifting synths and a steady pulse.',
  review: {
    title: 'You say yes first.',
    support: 'Nothing goes out on its own.',
  },
  close: {
    title: 'What would you ask?',
    support: `${getLimit('free', 'aiWeeklyMessageLimit')} messages a week are free.`,
  },
} as const;

export const CARD_STORY = {
  title: ['Your page,', 'in your wallet.'],
  availability: 'Planned for Apple Wallet. Not out yet.',
  address: 'jov.ie/artist',
  artist: 'Ivo Lindqvist',
  scan: 'Scan to open',
  profile: {
    title: 'They scan it.',
    support: 'Your page would open in their browser, with no app.',
  },
  close: {
    title: 'Want one?',
    support: 'Leave your email, and we’ll write when it works.',
  },
} as const;

export const SEARCH_STORY = {
  title: 'Two keys to anywhere.',
  support: 'Press Command and K, then type where you’re going.',
  find: {
    title: 'A few letters are enough.',
    support: 'It finds the page, or the song.',
  },
  ask: {
    title: 'Ask from the same box.',
    support: 'Pick one, and Jovie opens it in chat.',
  },
  close: { title: 'Less looking. More making.', support: 'Your page is free.' },
} as const;

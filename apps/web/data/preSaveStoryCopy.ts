import { getClaimProfileIntent } from '@/data/marketingCtaIntents';
import { DEMO_ARTIST_RELEASES, IVO_NAME } from '@/lib/demo-artist-releases';

const release = DEMO_ARTIST_RELEASES.find(
  item => item.slug === 'paper-satellites'
);
if (!release?.artworkUrl) throw new Error('Missing Paper Satellites demo');
const query = encodeURIComponent(`${release.title} ${IVO_NAME}`);

const SWAP = {
  headline: ['Every pre-save becomes', 'a fan you can reach again.'],
  lead: 'They sign up on your page, and stay on your list.',
  comparison: ['The app keeps the fan.', 'Here, you do.'],
  summary: 'A native pre-save is for one song. Your list is for all of them.',
  identity: 'You know who',
  nativeAnswer:
    "A native pre-save puts one song in a library, and the music app keeps the listener. When your next song comes out, you start from zero. On Jovie, people join your list whatever app they use, and they're still there for the next one. So no, it isn't a native pre-save, and that's on purpose.",
} as const;

export const PRE_SAVE_STORY = {
  ...SWAP,
  claim: getClaimProfileIntent(),
  release: {
    title: release.title,
    artist: IVO_NAME,
    artwork: release.artworkUrl,
    date: release.releaseDate,
  },
  updates: 'Get Updates',
  cards: [
    {
      title: 'Native pre-save',
      points: [
        'One song, in one library',
        'The music app knows who',
        'Next song, start again',
      ],
    },
    {
      title: 'Sign-up on Jovie',
      points: [
        'Every song, in any app',
        SWAP.identity,
        "Next song, they're still there",
      ],
    },
  ],
  playback: 'Then it just plays.',
  playbackLead: "The link stays the same, so there's nothing to post again.",
  providers: [
    {
      key: 'soundcloud',
      label: 'SoundCloud',
      url: `https://soundcloud.com/search?q=${query}`,
    },
    {
      key: 'spotify',
      label: 'Spotify',
      url: `https://open.spotify.com/search/${query}`,
    },
    {
      key: 'apple_music',
      label: 'Apple Music',
      url: `https://music.apple.com/us/search?term=${query}`,
    },
  ],
  faqTitle: 'Good to know.',
  faq: [
    {
      question: 'Is this a native Spotify or Apple Music pre-save?',
      answer: SWAP.nativeAnswer,
    },
    {
      question: "Isn't a pre-save less work for people?",
      answer:
        "Often it's more. Links from Instagram or TikTok can open where they aren't signed in to Spotify, so they have to log in first. Here they only need an email address.",
    },
    {
      question: 'Will the song be in their library?',
      answer:
        "Not by itself. When it's out, the same link opens it in the app they choose, and they can save it there.",
    },
    {
      question: 'My distributor gave me a pre-save link. Can I use it?',
      answer: 'Yes. Add it to your profile, and use both.',
    },
  ],
  closing: 'Put the next one up.',
  closingLead: 'Your page is free.',
} as const;

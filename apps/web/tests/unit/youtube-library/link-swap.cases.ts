import type { VideoLinkTreatment } from '@/lib/youtube-library/link-scan';
import type {
  VideoLinkSwapBlock,
  VideoLinkTarget,
} from '@/lib/youtube-library/link-swap';

/**
 * The link swap test set. Every channel, song and person here is invented.
 * Each case says what must happen to each link, so a planner is graded on the
 * outcome in the description and not on how it got there.
 */
export interface LinkSwapCase {
  readonly name: string;
  readonly description: string;
  readonly targets: readonly VideoLinkTarget[];
  /** Every link in order, and what Jovie may do with it. */
  readonly links: readonly (readonly [string, VideoLinkTreatment])[];
  /** The exact description that must come out, or why nothing may change. */
  readonly expected: string | { readonly blocked: VideoLinkSwapBlock };
}

const A = '4aaaaaaaaaaaaaaaaaaaaa';
const B = '4bbbbbbbbbbbbbbbbbbbbb';
const spotify = (id: string) => `https://open.spotify.com/track/${id}`;
const song = (
  raw: string,
  id: string,
  slug: string,
  extra: Partial<VideoLinkTarget> = {}
): VideoLinkTarget => ({
  raw,
  sourceKey: `spotify:${id}`,
  jovieUrl: `https://jov.ie/l/${slug}`,
  ...extra,
});
const confirmed = (raw: string, jovieUrl: string): VideoLinkTarget => ({
  raw,
  sourceKey: null,
  jovieUrl,
  confirmedByCreator: true,
});

const AMAZON = 'https://www.amazon.com/dp/B000000001?tag=vandiary-20&th=1';

export const LINK_SWAP_CASES: readonly LinkSwapCase[] = [
  {
    name: 'a raw song link on a travel channel, by someone else',
    description: `We slept at 2,400 m.\n\n🎵 Song: ${spotify(A)}?si=abc123\nFilmed on a phone.`,
    targets: [song(`${spotify(A)}?si=abc123`, A, 'coldpass')],
    links: [[`${spotify(A)}?si=abc123`, 'swap']],
    expected:
      'We slept at 2,400 m.\n\n🎵 Song: https://jov.ie/l/coldpass\nFilmed on a phone.',
  },
  {
    name: 'every kind at once: only the song, the bio page and the smart link move',
    description: `Listen ${spotify(A)}\nEverything: https://linktr.ee/vandiary\nPre-order https://ffm.to/coldpass\nStove ${AMAZON}\nHat https://amzn.to/3abcdef\nIG https://instagram.com/vandiary\nPart 1 https://youtu.be/aaaaaaaaaaa\nMap https://bit.ly/vanmap`,
    targets: [
      song(spotify(A), A, 'coldpass'),
      confirmed('https://linktr.ee/vandiary', 'https://jov.ie/vandiary'),
      confirmed('https://ffm.to/coldpass', 'https://jov.ie/l/coldpass'),
    ],
    links: [
      [spotify(A), 'swap'],
      ['https://linktr.ee/vandiary', 'ask'],
      ['https://ffm.to/coldpass', 'ask'],
      [AMAZON, 'keep'],
      ['https://amzn.to/3abcdef', 'keep'],
      ['https://instagram.com/vandiary', 'keep'],
      ['https://youtu.be/aaaaaaaaaaa', 'keep'],
      ['https://bit.ly/vanmap', 'keep'],
    ],
    expected: `Listen https://jov.ie/l/coldpass\nEverything: https://jov.ie/vandiary\nPre-order https://jov.ie/l/coldpass\nStove ${AMAZON}\nHat https://amzn.to/3abcdef\nIG https://instagram.com/vandiary\nPart 1 https://youtu.be/aaaaaaaaaaa\nMap https://bit.ly/vanmap`,
  },
  {
    name: 'one address is the start of another',
    description: 'A https://ffm.to/cold\nB https://ffm.to/coldpass',
    targets: [
      confirmed('https://ffm.to/cold', 'https://jov.ie/l/cold'),
      confirmed('https://ffm.to/coldpass', 'https://jov.ie/l/coldpass'),
    ],
    links: [
      ['https://ffm.to/cold', 'ask'],
      ['https://ffm.to/coldpass', 'ask'],
    ],
    expected: 'A https://jov.ie/l/cold\nB https://jov.ie/l/coldpass',
  },
  {
    name: 'only the longer of two addresses is approved',
    description: 'A https://ffm.to/cold\nB https://ffm.to/coldpass',
    targets: [
      confirmed('https://ffm.to/coldpass', 'https://jov.ie/l/coldpass'),
    ],
    links: [
      ['https://ffm.to/cold', 'ask'],
      ['https://ffm.to/coldpass', 'ask'],
    ],
    expected: 'A https://ffm.to/cold\nB https://jov.ie/l/coldpass',
  },
  {
    name: 'the same link twice changes twice',
    description: `Top ${spotify(A)}\nAgain: ${spotify(A)}.`,
    targets: [song(spotify(A), A, 'coldpass')],
    links: [
      [spotify(A), 'swap'],
      [spotify(A), 'swap'],
    ],
    expected:
      'Top https://jov.ie/l/coldpass\nAgain: https://jov.ie/l/coldpass.',
  },
  {
    name: 'two songs with one name keep their own links',
    description: `Home by Oda: ${spotify(A)}\nHome by Ilse: ${spotify(B)}`,
    targets: [
      song(spotify(A), A, 'home-oda'),
      song(spotify(B), B, 'home-ilse'),
    ],
    links: [
      [spotify(A), 'swap'],
      [spotify(B), 'swap'],
    ],
    expected:
      'Home by Oda: https://jov.ie/l/home-oda\nHome by Ilse: https://jov.ie/l/home-ilse',
  },
  {
    name: 'trap: the other song with that name was resolved',
    description: `Home by Oda: ${spotify(A)}`,
    targets: [{ ...song(spotify(A), B, 'home-ilse') }],
    links: [[spotify(A), 'swap']],
    expected: { blocked: 'wrong-song' },
  },
  {
    name: 'trap: an affiliate tag on a shop that is not Amazon',
    description:
      'Mic https://gear.example.com/mic?ref=vandiary&color=black\nTent https://tents.example.com/x?aff_id=9',
    targets: [
      confirmed(
        'https://gear.example.com/mic?ref=vandiary&color=black',
        'https://jov.ie/l/mic'
      ),
    ],
    links: [
      ['https://gear.example.com/mic?ref=vandiary&color=black', 'keep'],
      ['https://tents.example.com/x?aff_id=9', 'keep'],
    ],
    expected: { blocked: 'protected-link' },
  },
  {
    name: 'trap: an Apple Music link that pays the creator',
    description:
      'https://music.apple.com/us/album/cold-pass/1000000001?i=1000000002&at=1000lABC',
    targets: [],
    links: [
      [
        'https://music.apple.com/us/album/cold-pass/1000000001?i=1000000002&at=1000lABC',
        'keep',
      ],
    ],
    expected:
      'https://music.apple.com/us/album/cold-pass/1000000001?i=1000000002&at=1000lABC',
  },
  {
    name: 'trap: a music credit the license says to leave as written',
    description: `Track: Cold Pass\nMusic provided by Example Library\nFree Download / Stream: ${spotify(A)}\n\nMy pick: ${spotify(B)}`,
    targets: [song(spotify(B), B, 'mypick')],
    links: [
      [spotify(A), 'keep'],
      [spotify(B), 'swap'],
    ],
    expected: `Track: Cold Pass\nMusic provided by Example Library\nFree Download / Stream: ${spotify(A)}\n\nMy pick: https://jov.ie/l/mypick`,
  },
  {
    name: 'trap: a song in that credit was approved by mistake',
    description: `Music: Cold Pass, royalty free\n${spotify(A)}`,
    targets: [song(spotify(A), A, 'coldpass')],
    links: [[spotify(A), 'keep']],
    expected: { blocked: 'protected-link' },
  },
  {
    name: 'an artist page is not a song, so the creator has to say',
    description: 'Me: https://open.spotify.com/artist/4ccccccccccccccccccccc',
    targets: [
      {
        raw: 'https://open.spotify.com/artist/4ccccccccccccccccccccc',
        sourceKey: null,
        jovieUrl: 'https://jov.ie/someone',
      },
    ],
    links: [['https://open.spotify.com/artist/4ccccccccccccccccccccc', 'ask']],
    expected: { blocked: 'unconfirmed' },
  },
  {
    name: 'campaign tags travel, and the app named in the line still opens',
    description: `On Spotify: ${spotify(A)}?utm_source=yt&utm_campaign=van (new)`,
    targets: [
      song(`${spotify(A)}?utm_source=yt&utm_campaign=van`, A, 'coldpass', {
        opensService: true,
      }),
    ],
    links: [[`${spotify(A)}?utm_source=yt&utm_campaign=van`, 'swap']],
    expected:
      'On Spotify: https://jov.ie/l/coldpass?dsp=spotify&utm_source=yt&utm_campaign=van (new)',
  },
  {
    name: 'brackets, full-width marks and Windows line ends stay put',
    description: `(${spotify(A)})\r\n聴く：${spotify(B)}。\r\n  end  `,
    targets: [song(spotify(A), A, 'a'), song(spotify(B), B, 'b')],
    links: [
      [spotify(A), 'swap'],
      [spotify(B), 'swap'],
    ],
    expected: '(https://jov.ie/l/a)\r\n聴く：https://jov.ie/l/b。\r\n  end  ',
  },
  {
    name: 'a link already on Jovie is left alone',
    description: 'https://jov.ie/l/coldpass and https://jov.ie/vandiary',
    targets: [],
    links: [
      ['https://jov.ie/l/coldpass', 'already'],
      ['https://jov.ie/vandiary', 'already'],
    ],
    expected: 'https://jov.ie/l/coldpass and https://jov.ie/vandiary',
  },
  {
    name: 'trap: an address that only looks like Jovie',
    description: `https://jov.ie.example.com/l/x ${spotify(A)}`,
    targets: [
      {
        ...song(spotify(A), A, 'x'),
        jovieUrl: 'https://jov.ie.example.com/l/x',
      },
    ],
    links: [
      ['https://jov.ie.example.com/l/x', 'keep'],
      [spotify(A), 'swap'],
    ],
    expected: { blocked: 'not-a-jovie-link' },
  },
  {
    name: 'trap: a Jovie address that opens the app instead of a song',
    description: spotify(A),
    targets: [
      { ...song(spotify(A), A, 'x'), jovieUrl: 'https://jov.ie/app/x' },
    ],
    links: [[spotify(A), 'swap']],
    expected: { blocked: 'not-a-jovie-link' },
  },
  {
    name: 'the limit is bytes: emoji push a shorter-looking text over it',
    description: `${'🎵'.repeat(1240)}\nhttps://ffm.to/a`,
    targets: [
      confirmed(
        'https://ffm.to/a',
        'https://jov.ie/l/a-much-longer-address-than-before'
      ),
    ],
    links: [['https://ffm.to/a', 'ask']],
    expected: { blocked: 'description-too-long' },
  },
  {
    name: 'an approved link that is no longer there stops the edit',
    description: 'Nothing here now.',
    targets: [song(spotify(A), A, 'coldpass')],
    links: [],
    expected: { blocked: 'link-not-found' },
  },
  {
    name: 'no links at all',
    description: 'Thanks for watching. Write to hello at example dot com',
    targets: [],
    links: [],
    expected: 'Thanks for watching. Write to hello at example dot com',
  },
];

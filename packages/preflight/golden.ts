import type { LanguageTerm } from './lists.ts';

/**
 * Preflight eval set. Every miss or false flag found in the wild becomes a
 * case here before its fix lands; a rule change ships only if this set's
 * precision and recall do not drop (see golden.test.ts).
 */
export interface GoldenCase {
  readonly text: string;
  readonly track: 'speech' | 'caption' | 'onscreen';
  /** Rules that must fire, nothing else. Empty = must stay clean. */
  readonly expect: readonly string[];
}

/** A made-up word standing in for the private slur list in public tests. */
export const SYNTHETIC_SLUR: LanguageTerm = {
  kind: 'slur',
  pattern: 'zarkworts?',
};

export const GOLDEN: readonly GoldenCase[] = [
  // Profanity: hits.
  {
    text: 'what the fuck was that drop',
    track: 'speech',
    expect: ['language.profanity'],
  },
  {
    text: 'This set is SHIT hot',
    track: 'caption',
    expect: ['language.profanity'],
  },
  {
    text: 'total bullshit from the label',
    track: 'speech',
    expect: ['language.profanity'],
  },
  { text: "fuckin' right", track: 'speech', expect: ['language.profanity'] },
  // Profanity: near misses that must stay clean.
  { text: 'grab a cocktail at the after party', track: 'speech', expect: [] },
  { text: 'live from Scunthorpe tonight', track: 'onscreen', expect: [] },
  { text: 'shiitake mushrooms backstage', track: 'caption', expect: [] },
  { text: 'let me assess the mix', track: 'speech', expect: [] },
  { text: 'the cockpit view on the flight home', track: 'speech', expect: [] },
  { text: 'a cumulative total of 40 shows', track: 'caption', expect: [] },
  { text: 'Dickens on the reading list', track: 'speech', expect: [] },
  // Sexual.
  {
    text: 'no porn in the comments please',
    track: 'caption',
    expect: ['language.sexual'],
  },
  // Slurs: the real list is private (see lists.ts), so the public set uses
  // a made-up slur, SYNTHETIC_SLUR, to prove the slur path end to end. The
  // private list's own hits and near misses run from JovieInc/Ops evals when
  // JOVIE_PRIVATE_DIR is set (preflight.test.ts).
  {
    text: 'he called him a zarkwort',
    track: 'speech',
    expect: ['language.slur'],
  },
  {
    text: 'Zarkworts, all of them',
    track: 'caption',
    expect: ['language.slur'],
  },
  { text: 'the zarkwortian empire', track: 'caption', expect: [] },
  // Contact details.
  {
    text: 'text me at 310-555-0147',
    track: 'onscreen',
    expect: ['privacy.contact-details'],
  },
  {
    text: 'bookings: dj.tim@example.com',
    track: 'caption',
    expect: ['privacy.contact-details'],
  },
  {
    text: 'call (213) 555 0199 now',
    track: 'speech',
    expect: ['privacy.contact-details'],
  },
  { text: 'we played 1,250 shows in 2026', track: 'caption', expect: [] },
  { text: 'track 3 at 128 bpm', track: 'onscreen', expect: [] },
  // Shared copy floor.
  {
    text: 'buy streams and you will blow up',
    track: 'speech',
    expect: ['copy.artificial-engagement'],
  },
  {
    text: 'guaranteed streams on every release',
    track: 'caption',
    expect: ['copy.guaranteed-results'],
  },
  // Clean.
  {
    text: 'Thanks for coming out to the show tonight',
    track: 'speech',
    expect: [],
  },
];

/**
 * Standalone wearability of a merch phrase.
 *
 * The bar (Tim, Nov 28 2026): a shirt should sell to someone who has never
 * heard of the artist. Picture a college freshman on her first weekend out,
 * flipping through the souvenir tees in a shop on South Street. The phrase
 * has to land on its own:
 *
 * - "Save the Night" works great: a going-out rallying cry, funny, people
 *   cheer when they read it.
 * - "Take Me Over" works: flirty, fine to wear out.
 * - "Never Say a Word" does not stand alone: never say a word about what?
 *
 * This is the deterministic half of the merch quality bar. It ranks catalog
 * titles so weak phrases are skipped before any artwork is generated. It is
 * transparent on purpose: every point it gives or takes is a named reason.
 * The taste half (a critic model and Tim's own A/B picks) layers on top and
 * never overrides a hard reject here.
 *
 * @see docs/merch/FASHION_QUALITY_BAR.md
 */

export type MerchPhraseTier = 'hero' | 'support' | 'skip';

export interface MerchPhraseAssessment {
  /** 0-100. Higher reads better on a shirt with no context. */
  readonly score: number;
  /**
   * hero: can be the whole shirt in big type.
   * support: wearable as a small chest print or under a graphic.
   * skip: do not put it on a shirt.
   */
  readonly tier: MerchPhraseTier;
  /** Named reasons, signed, in the order they were applied. */
  readonly reasons: readonly string[];
}

export const MERCH_PHRASE_HERO_MIN_SCORE = 70;
export const MERCH_PHRASE_SUPPORT_MIN_SCORE = 45;
const MAX_WORDS = 6;
const MAX_CHARACTERS = 28;

/** Release metadata that is never part of a wearable phrase. */
const METADATA_PATTERN =
  /\b(?:feat\.?|ft\.?|remix(?:es|ed)?|mix|edit|version|remaster(?:ed)?|acoustic|instrumental|demo|deluxe|bonus|intro|outro|interlude|skit|vol\.?\s*\d+|ep|lp|reprise|extended mix)\b/i;
const LIVE_RECORDING_PATTERN = /\blive (?:at|from|in|on)\b/i;

/** Verbs that turn a title into a call to the wearer (and their night). */
const IMPERATIVE_OPENERS = new Set([
  'bring',
  'burn',
  'call',
  'catch',
  'come',
  'dance',
  "don't",
  'dont',
  'drink',
  'feel',
  'get',
  'give',
  'go',
  'hold',
  'keep',
  'kiss',
  'let',
  'light',
  'lose',
  'love',
  'make',
  'meet',
  'play',
  'pour',
  'ride',
  'run',
  'save',
  'say',
  'set',
  'shake',
  'show',
  'stay',
  'take',
  'tell',
  'turn',
  'wake',
]);

/** The wearer talking, or being talked to. Reads personal and a bit flirty. */
const ADDRESS_WORDS = new Set([
  'i',
  "i'm",
  'im',
  'me',
  'my',
  'we',
  'us',
  'our',
  'you',
  "you're",
  'your',
  'babe',
  'baby',
  'girl',
  'boy',
]);

/** The going-out scene the buyer is in when she reads the shirt. */
const SCENE_WORDS = new Set([
  'after',
  'all-nighter',
  'bad',
  'club',
  'crazy',
  'dance',
  'dancing',
  'disco',
  'drunk',
  'fire',
  'forever',
  'free',
  'good',
  'heat',
  'heaven',
  'high',
  'kiss',
  'loud',
  'love',
  'lover',
  'midnight',
  'night',
  'nights',
  'party',
  'rave',
  'ride',
  'shots',
  'summer',
  'sunrise',
  'supernova',
  'sweet',
  'tonight',
  'trouble',
  'wasted',
  'weekend',
  'wild',
  'young',
]);

/** Objects that point at context the stranger does not have. */
const DANGLING_WORDS = new Set([
  'about',
  'anything',
  'how',
  'it',
  'nothing',
  'something',
  'that',
  'thing',
  'this',
  'what',
  'when',
  'where',
  'why',
  'word',
  'words',
]);

/** Openers that withhold rather than invite. */
const WITHHOLDING_OPENERS = new Set([
  'never',
  'nobody',
  'nothing',
  'no',
  "can't",
  'cant',
  "won't",
  'wont',
  'without',
]);

/** Heavy feelings read as a diary page, not a night out. */
const MELANCHOLY_WORDS = new Set([
  'alone',
  'broken',
  'cry',
  'crying',
  'empty',
  'ghost',
  'gone',
  'goodbye',
  'grief',
  'hurt',
  'lonely',
  'lost',
  'miss',
  'missing',
  'pain',
  'regret',
  'remember',
  'sad',
  'sorry',
  'tears',
]);

/** A title that starts mid-sentence reads like a fragment. */
const FRAGMENT_OPENERS = new Set([
  'and',
  'because',
  'but',
  'for',
  'from',
  'if',
  'of',
  'or',
  'so',
  'to',
  'with',
]);

function normalizedWords(phrase: string): string[] {
  return phrase
    .toLocaleLowerCase()
    .replaceAll('’', "'")
    .replaceAll(/[^\p{L}\p{N}' -]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function normalizedText(value: string): string {
  return normalizedWords(value).join(' ');
}

function tierFor(score: number): MerchPhraseTier {
  if (score >= MERCH_PHRASE_HERO_MIN_SCORE) return 'hero';
  if (score >= MERCH_PHRASE_SUPPORT_MIN_SCORE) return 'support';
  return 'skip';
}

function skip(reason: string): MerchPhraseAssessment {
  return { score: 0, tier: 'skip', reasons: [reason] };
}

/**
 * Scores how well a phrase works on a shirt worn by someone who does not know
 * the artist. Pure and deterministic.
 */
export function assessMerchPhrase(
  phrase: string,
  options: { readonly artistName?: string | null } = {}
): MerchPhraseAssessment {
  const text = phrase.trim().replaceAll(/\s+/g, ' ');
  const words = normalizedWords(text);

  if (words.length === 0) return skip('-empty');
  if (/[()[\]{}]/.test(text)) return skip('-parenthetical release metadata');
  if (/\s[-–—]\s/.test(text)) return skip('-dash-separated release metadata');
  if (METADATA_PATTERN.test(text) || LIVE_RECORDING_PATTERN.test(text)) {
    return skip('-release metadata (remix, edit, feat, version)');
  }
  if (!/\p{L}/u.test(text)) return skip('-no words to read');
  if (words.length > MAX_WORDS) return skip(`-over ${MAX_WORDS} words`);
  if (text.length > MAX_CHARACTERS) {
    return skip(`-over ${MAX_CHARACTERS} characters`);
  }
  if (
    options.artistName &&
    normalizedText(options.artistName) === normalizedText(text)
  ) {
    return skip('-artist name is a signature, not a phrase');
  }

  const reasons: string[] = [];
  let score = 50;
  const add = (points: number, reason: string) => {
    score += points;
    reasons.push(`${points > 0 ? '+' : ''}${points} ${reason}`);
  };

  const [first = ''] = words;
  if (IMPERATIVE_OPENERS.has(first)) add(18, 'calls the wearer to act');
  if (words.some(word => ADDRESS_WORDS.has(word))) {
    add(10, 'personal address (me, you, babe)');
  }
  if (words.some(word => SCENE_WORDS.has(word))) {
    add(14, 'going-out scene word');
  }
  if (words.length >= 2 && words.length <= 4) add(8, 'two to four words');
  if (text.length <= 16) add(6, 'reads from across a room');

  if (words.some(word => DANGLING_WORDS.has(word))) {
    add(-14, 'points at missing context');
  }
  if (WITHHOLDING_OPENERS.has(first)) add(-10, 'opens by withholding');
  if (words.some(word => MELANCHOLY_WORDS.has(word))) {
    add(-12, 'heavy feeling, not a night out');
  }
  if (FRAGMENT_OPENERS.has(first)) add(-10, 'starts mid-sentence');
  if (words.length > 4) add(-8, 'long for a chest print');

  const bounded = Math.max(0, Math.min(100, score));
  return { score: bounded, tier: tierFor(bounded), reasons };
}

/** A weak phrase is never the automatic pick; the artist can still choose it. */
export function recommendMerchSource<
  T extends { readonly wearability: MerchPhraseTier },
>(candidates: readonly T[]): T | null {
  return candidates.find(candidate => candidate.wearability !== 'skip') ?? null;
}

/**
 * The tier a verified phrase is set at. A phrase the check would skip reached
 * the generator as the artist's own pick, so it is set, but only in the
 * quieter support looks.
 */
export function printablePhraseTier(
  phrase: string,
  options: { readonly artistName?: string | null } = {}
): Exclude<MerchPhraseTier, 'skip'> {
  const { tier } = assessMerchPhrase(phrase, options);
  return tier === 'skip' ? 'support' : tier;
}

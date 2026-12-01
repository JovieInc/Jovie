import type { AuthorMatch } from './types';

const NAME_SUFFIXES = new Set(['jr', 'sr', 'ii', 'iii', 'iv', 'phd', 'md']);

/**
 * Lowercased name tokens without diacritics, punctuation, initials or
 * suffixes: "Mara J. Ellison" and "Mara Ellison" both give [mara, ellison].
 */
export function authorNameTokens(name: string): string[] {
  return name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .split(' ')
    .filter(token => token.length > 1 && !NAME_SUFFIXES.has(token));
}

/**
 * Whether a book's credited author is the creator we searched for.
 * - `exact`: same name once initials and suffixes are dropped.
 * - `middle_name`: same first and last name, with extra middle names
 *   ("Mara Jane Quinn Ellison" for "Mara Ellison").
 * Anything else, including a shared surname or a hyphenated surname, is a
 * different person.
 */
export function matchAuthorName(
  query: string,
  credited: string
): AuthorMatch | null {
  const wanted = authorNameTokens(query);
  const got = authorNameTokens(credited);
  if (wanted.length < 2 || got.length < 2) return null;
  if (wanted.join(' ') === got.join(' ')) return 'exact';
  const sameEnds =
    wanted[0] === got[0] && wanted[wanted.length - 1] === got[got.length - 1];
  if (!sameEnds) return null;
  // One side may carry middle names the other drops ("Mara Ellison" and
  // "Mara Jane Quinn Ellison"); the shorter side's middle names must all appear.
  const [fewer, more] =
    wanted.length <= got.length ? [wanted, got] : [got, wanted];
  const moreMiddle = new Set(more.slice(1, -1));
  return fewer.slice(1, -1).every(token => moreMiddle.has(token))
    ? 'middle_name'
    : null;
}

/** Best match across every credited author on a book. */
export function bestAuthorMatch(
  query: string,
  credited: readonly string[]
): AuthorMatch | null {
  let best: AuthorMatch | null = null;
  for (const name of credited) {
    const match = matchAuthorName(query, name);
    if (match === 'exact') return 'exact';
    best = best ?? match;
  }
  return best;
}

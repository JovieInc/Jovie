import { describe, expect, it } from 'vitest';
import { bestAuthorMatch, matchAuthorName } from './author-match';

describe('matchAuthorName', () => {
  it('treats initials, punctuation and case as the same name', () => {
    expect(matchAuthorName('Mara Ellison', 'Mara J. Ellison')).toBe('exact');
    expect(matchAuthorName('mara ellison', 'MARA ELLISON')).toBe('exact');
    expect(matchAuthorName('José Álvarez', 'Jose Alvarez')).toBe('exact');
  });

  it('accepts extra middle names on either side', () => {
    expect(matchAuthorName('Mara Ellison', 'Mara Jane Quinn Ellison')).toBe(
      'middle_name'
    );
    expect(matchAuthorName('Mara Jane Quinn Ellison', 'Mara Ellison')).toBe(
      'middle_name'
    );
  });

  it('rejects namesakes that share only part of the name', () => {
    expect(matchAuthorName('Mara Ellison', 'Maria Ellison')).toBeNull();
    expect(matchAuthorName('Mara Ellison', 'Mara Ellison-Price')).toBeNull();
    expect(matchAuthorName('Mara Ellison', 'Mara Ellisonne')).toBeNull();
    expect(matchAuthorName('Ellison', 'Mara Ellison')).toBeNull();
  });

  it('picks the best credit on a co-authored book', () => {
    expect(
      bestAuthorMatch('Mara Ellison', ['Jane Roe', 'Mara J. Ellison'])
    ).toBe('exact');
    expect(bestAuthorMatch('Mara Ellison', ['Jane Roe'])).toBeNull();
  });
});

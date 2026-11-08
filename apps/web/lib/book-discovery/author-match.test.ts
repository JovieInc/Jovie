import { describe, expect, it } from 'vitest';
import { bestAuthorMatch, matchAuthorName } from './author-match';

describe('matchAuthorName', () => {
  it('treats initials, punctuation and case as the same name', () => {
    expect(matchAuthorName('Daniel Kang', 'Daniel S. Kang')).toBe('exact');
    expect(matchAuthorName('daniel kang', 'DANIEL KANG')).toBe('exact');
    expect(matchAuthorName('José Álvarez', 'Jose Alvarez')).toBe('exact');
  });

  it('accepts extra middle names on either side', () => {
    expect(matchAuthorName('Daniel Kang', 'Daniel Shin Un Kang')).toBe(
      'middle_name'
    );
    expect(matchAuthorName('Daniel Shin Un Kang', 'Daniel Kang')).toBe(
      'middle_name'
    );
  });

  it('rejects namesakes that share only part of the name', () => {
    expect(matchAuthorName('Daniel Kang', 'David Kang')).toBeNull();
    expect(matchAuthorName('Daniel Kang', 'Daniel Kang-Lee')).toBeNull();
    expect(matchAuthorName('Daniel Kang', 'Daniel Kangas')).toBeNull();
    expect(matchAuthorName('Kang', 'Daniel Kang')).toBeNull();
  });

  it('picks the best credit on a co-authored book', () => {
    expect(bestAuthorMatch('Daniel Kang', ['Jane Roe', 'Daniel S. Kang'])).toBe(
      'exact'
    );
    expect(bestAuthorMatch('Daniel Kang', ['Jane Roe'])).toBeNull();
  });
});

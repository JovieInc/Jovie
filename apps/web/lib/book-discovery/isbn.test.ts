import { describe, expect, it } from 'vitest';
import { toIsbn10, toIsbn13 } from './isbn';

describe('isbn', () => {
  it('normalizes ISBN-13 and ISBN-10 to a checked ISBN-13', () => {
    expect(toIsbn13('978-1-999-99001-5')).toBe('9781999990015');
    expect(toIsbn13('1999990013')).toBe('9781999990015');
    expect(toIsbn13('080442957X')).toBe('9780804429573');
  });

  it('drops values that fail the checksum', () => {
    expect(toIsbn13('9781999990016')).toBeNull();
    expect(toIsbn13('1999990014')).toBeNull();
    expect(toIsbn13('')).toBeNull();
    expect(toIsbn13(null)).toBeNull();
  });

  it('gives the ISBN-10 Amazon product routes use', () => {
    expect(toIsbn10('9781999990015')).toBe('1999990013');
    expect(toIsbn10('9780804429573')).toBe('080442957X');
    expect(toIsbn10('9791032305690')).toBeNull();
  });
});

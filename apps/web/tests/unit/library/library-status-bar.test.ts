import { describe, expect, it } from 'vitest';
import { formatLibraryStatusLabel } from '@/app/app/(shell)/library/library-status-bar';

describe('formatLibraryStatusLabel', () => {
  it.each([
    [1, 1, '1 of 1 Item'],
    [2, 2, '2 of 2 Items'],
    [21, 28, '21 of 28 Items'],
    [3, 5, '3 of 5 Items'],
  ])(
    'agrees the noun with total=%i when visible=%i',
    (visible, total, expected) => {
      expect(formatLibraryStatusLabel(visible, total)).toBe(expected);
    }
  );
});

import { describe, expect, it } from 'vitest';
import {
  formatShelfReleaseMeta,
  formatSongReleaseYear,
  isLongShelfTitle,
  isShelfReleaseUpcoming,
} from './profile-featured-shelf-copy';

describe('featured shelf copy', () => {
  it('formats Night Ferry as Single, December 12', () => {
    expect(formatShelfReleaseMeta('single', '2026-12-12T00:00:00.000Z')).toBe(
      'Single, December 12'
    );
  });

  it('reads the UTC year for song rows', () => {
    expect(formatSongReleaseYear('2026-12-12T00:00:00.000Z')).toBe('2026');
  });

  it('treats titles longer than 18 characters as long', () => {
    expect(isLongShelfTitle('Night Ferry')).toBe(false);
    expect(isLongShelfTitle('Glass Coast (Harbour Lights Remix)')).toBe(true);
  });

  it('treats a future date as upcoming and a missing date as not', () => {
    const now = new Date('2026-12-25T00:00:00.000Z');
    expect(isShelfReleaseUpcoming('2026-12-26T00:00:00.000Z', now)).toBe(true);
    expect(isShelfReleaseUpcoming(null, now)).toBe(false);
  });
});

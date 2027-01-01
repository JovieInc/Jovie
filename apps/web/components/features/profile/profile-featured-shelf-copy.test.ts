import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  formatShelfReleaseMeta,
  formatSongReleaseYear,
  isLongShelfTitle,
  isShelfReleaseUpcoming,
  SHELF_LISTEN_CTA,
  SHELF_UPCOMING_CTA,
} from './profile-featured-shelf-copy';

const dir = dirname(fileURLToPath(import.meta.url));

describe('featured shelf copy', () => {
  it('formats Night Ferry as Single, December 12', () => {
    expect(
      formatShelfReleaseMeta(
        'single',
        '2026-12-12T00:00:00.000Z',
        new Date('2026-12-25')
      )
    ).toBe('Single, December 12');
  });

  it('shows month and year for an older release', () => {
    expect(
      formatShelfReleaseMeta('single', '2024-06-21', new Date('2026-12-25'))
    ).toBe('Single, June 2024');
  });

  it('reads the UTC year for song rows', () => {
    expect(formatSongReleaseYear('2026-12-12T00:00:00.000Z')).toBe('2026');
  });

  it('treats titles longer than 18 characters as long', () => {
    expect(isLongShelfTitle('Night Ferry')).toBe(false);
    expect(isLongShelfTitle('Glass Coast (Harbour Lights Remix)')).toBe(true);
  });

  it('keeps one upcoming CTA token so midnight tests cannot assert a retired label', () => {
    expect(SHELF_UPCOMING_CTA).toBe('Get Alerts');
    expect(SHELF_LISTEN_CTA).toBe('Listen');
    const shelf = readFileSync(join(dir, 'ProfileFeaturedShelf.tsx'), 'utf8');
    const tests = readFileSync(
      join(dir, 'ProfileFeaturedShelf.test.tsx'),
      'utf8'
    );
    expect(shelf).toContain('SHELF_UPCOMING_CTA');
    expect(shelf).not.toMatch(/Get Updates/);
    expect(tests).toContain('SHELF_UPCOMING_CTA');
    expect(tests).not.toMatch(/Get Updates/);
  });

  it('treats a future date as upcoming and a missing date as not', () => {
    const now = new Date('2026-12-25T00:00:00.000Z');
    expect(isShelfReleaseUpcoming('2026-12-26T00:00:00.000Z', now)).toBe(true);
    expect(isShelfReleaseUpcoming('2026-12-25T23:59:00Z', now, 'UTC')).toBe(
      false
    );
    expect(isShelfReleaseUpcoming('2026-12-25T23:59:00Z', now)).toBe(true);
    expect(isShelfReleaseUpcoming('invalid', now)).toBe(false);
    expect(isShelfReleaseUpcoming(null, now)).toBe(false);
  });
});

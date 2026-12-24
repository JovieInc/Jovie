import { describe, expect, it } from 'vitest';
import { isReleaseOut } from './release-state';

const now = new Date('2026-12-23T12:00:00.000Z');

describe('isReleaseOut', () => {
  it('treats a release from years ago as out', () => {
    expect(isReleaseOut({ releaseDate: '2014-05-12' }, { now })).toBe(true);
  });

  it('treats a release from last week as out', () => {
    expect(
      isReleaseOut(
        { releaseDate: new Date('2026-12-16T00:00:00.000Z') },
        { now }
      )
    ).toBe(true);
  });

  it('treats a release next month as not out, whatever its status', () => {
    expect(
      isReleaseOut(
        { releaseDate: '2027-01-22T00:00:00.000Z', status: 'released' },
        { now }
      )
    ).toBe(false);
  });

  it('uses the status when there is no date', () => {
    expect(
      isReleaseOut({ releaseDate: null, status: 'released' }, { now })
    ).toBe(true);
    expect(isReleaseOut({ releaseDate: null, status: 'draft' }, { now })).toBe(
      false
    );
    expect(
      isReleaseOut({ releaseDate: null, status: 'scheduled' }, { now })
    ).toBe(false);
    expect(isReleaseOut({ releaseDate: undefined }, { now })).toBe(false);
  });
});

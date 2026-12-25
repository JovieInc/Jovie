import { describe, expect, it } from 'vitest';
import type { ReleaseViewModel } from '@/lib/discography/types';
import {
  buildHomeStats,
  formatHomeDue,
  hasPlannedRelease,
  selectHomeLeadRelease,
} from './home-catalog';

const NOW = new Date('2026-12-23T12:00:00.000Z');

function release(overrides: Partial<ReleaseViewModel>): ReleaseViewModel {
  return {
    profileId: 'profile-1',
    id: 'release',
    title: 'Release',
    status: 'released',
    slug: 'release',
    smartLinkPath: '/paper-satellites/release',
    providers: [],
    releaseType: 'single',
    isExplicit: false,
    totalTracks: 1,
    ...overrides,
  } as ReleaseViewModel;
}

describe('selectHomeLeadRelease', () => {
  it('leads with the most opened release this week', () => {
    const lead = selectHomeLeadRelease(
      [
        release({
          id: 'new',
          title: 'Paper Satellites',
          releaseDate: '2026-05-02',
          weeklyStreams: 3,
        }),
        release({
          id: 'old',
          title: 'Night Ferry',
          releaseDate: '2013-10-30',
          weeklyStreams: 40,
        }),
      ],
      NOW
    );
    expect(lead).toMatchObject({ id: 'old', weeklyClicks: 40 });
  });

  it('falls back to the newest release when there are no numbers', () => {
    const lead = selectHomeLeadRelease(
      [
        release({ id: 'old', releaseDate: '2019-03-14', weeklyStreams: 0 }),
        release({ id: 'new', releaseDate: '2024-05-02', weeklyStreams: null }),
      ],
      NOW
    );
    expect(lead?.id).toBe('new');
    expect(lead?.weeklyClicks).toBeUndefined();
  });

  it('never leads with drafts, archived or future releases', () => {
    expect(
      selectHomeLeadRelease(
        [
          release({ id: 'draft', status: 'draft' }),
          release({ id: 'gone', deletedAt: '2026-01-01' }),
          release({ id: 'future', releaseDate: '2027-01-16' }),
        ],
        NOW
      )
    ).toBeNull();
  });
});

describe('hasPlannedRelease', () => {
  it('sees a scheduled or future-dated release as planned', () => {
    expect(hasPlannedRelease([release({ status: 'scheduled' })], NOW)).toBe(
      true
    );
    expect(
      hasPlannedRelease([release({ releaseDate: '2027-01-16' })], NOW)
    ).toBe(true);
    expect(
      hasPlannedRelease([release({ releaseDate: '2026-01-16' })], NOW)
    ).toBe(false);
    expect(
      hasPlannedRelease(
        [release({ status: 'draft', releaseDate: '2027-01-16' })],
        NOW
      )
    ).toBe(false);
  });
});

describe('formatHomeDue', () => {
  const now = new Date(2026, 11, 23, 9);

  it('says when something is due in plain words', () => {
    expect(formatHomeDue(null, now)).toBeUndefined();
    expect(formatHomeDue(new Date(2026, 11, 22), now)).toBe('Overdue');
    expect(formatHomeDue(new Date(2026, 11, 23, 18), now)).toBe('Today');
    expect(formatHomeDue(new Date(2026, 11, 24), now)).toBe('Tomorrow');
    expect(formatHomeDue(new Date(2026, 11, 25), now, 'en-US')).toBe('Friday');
    expect(formatHomeDue(new Date(2027, 0, 16), now, 'en-US')).toBe('Jan 16');
  });
});

describe('buildHomeStats', () => {
  it('leaves out zeros and missing numbers', () => {
    expect(
      buildHomeStats([
        { id: 'views', label: 'Profile Views', value: 1284 },
        { id: 'clicks', label: 'Link Clicks', value: 0 },
        { id: 'subs', label: 'Subscribers', value: undefined },
      ])
    ).toEqual([{ id: 'views', label: 'Profile Views', value: 1284 }]);
  });
});

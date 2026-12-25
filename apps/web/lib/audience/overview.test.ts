import { describe, expect, it } from 'vitest';
import {
  buildCumulativeGrowth,
  describeAnonymousVisitors,
  describeAudienceGrowth,
  describeAudienceLastAction,
  getAudiencePersonName,
  getAudiencePersonPlace,
  summarizeAudience,
} from './overview';

const NOW = Date.UTC(2026, 11, 23, 12, 0, 0);

describe('buildCumulativeGrowth', () => {
  it('ends at the total and starts from people first seen before the window', () => {
    const series = buildCumulativeGrowth(
      [
        { day: '2026-12-21', count: 2 },
        { day: '2026-12-23', count: 3 },
      ],
      10,
      NOW,
      5
    );
    expect(series).toEqual([5, 5, 7, 7, 10]);
  });

  it('ignores days outside the window and empty counts', () => {
    const series = buildCumulativeGrowth(
      [
        { day: '2025-01-01', count: 50 },
        { day: '2026-12-22', count: 0 },
      ],
      4,
      NOW,
      3
    );
    expect(series).toEqual([4, 4, 4]);
  });

  it('never goes below zero when daily counts exceed the total', () => {
    expect(
      buildCumulativeGrowth([{ day: '2026-12-23', count: 9 }], 3, NOW, 2)
    ).toEqual([0, 9]);
  });
});

describe('audience sentences', () => {
  it('explains growth over the last 90 days', () => {
    expect(describeAudienceGrowth(0)).toBe('Nobody new in the last 90 days.');
    expect(describeAudienceGrowth(1)).toBe(
      '1 person first visited in the last 90 days.'
    );
    expect(describeAudienceGrowth(1_240)).toBe(
      '1,240 first visited in the last 90 days.'
    );
  });

  it('counts visitors without a name', () => {
    expect(describeAnonymousVisitors(1)).toBe(
      "And 1 visitor who hasn't left a name"
    );
    expect(describeAnonymousVisitors(312)).toBe(
      "And 312 visitors who haven't left a name"
    );
  });
});

describe('person fields', () => {
  it('names a person by display name, else by how they joined', () => {
    expect(
      getAudiencePersonName({ displayName: ' Maja ', type: 'email' })
    ).toBe('Maja');
    expect(getAudiencePersonName({ displayName: null, type: 'sms' })).toBe(
      'SMS Subscriber'
    );
  });

  it('shows the decoded city, or nothing', () => {
    expect(
      getAudiencePersonPlace({ geoCity: 'S%C3%A3o%20Paulo', geoCountry: 'BR' })
    ).toBe('São Paulo');
    expect(getAudiencePersonPlace({ geoCity: null, geoCountry: 'BR' })).toBe(
      null
    );
  });

  it('describes the last action without the actor', () => {
    expect(describeAudienceLastAction(undefined)).toBeNull();
    expect(
      describeAudienceLastAction({
        label: 'x',
        eventType: 'content_checked_out',
        objectLabel: 'Slow Weather',
        platform: 'spotify',
      })
    ).toBe('Tapped Slow Weather on Spotify');
    expect(
      describeAudienceLastAction({ label: 'x', eventType: 'profile_visited' })
    ).toBe('Visited your profile');
    expect(
      describeAudienceLastAction({
        label: 'x',
        eventType: 'subscription_created',
      })
    ).toBe('Joined your list');
    expect(
      describeAudienceLastAction({
        label: 'Tour',
        eventType: 'tour_date_checked_out',
        objectLabel: 'London, 14 Feb',
      })
    ).toBe('Opened tickets for London, Feb 14');
    expect(describeAudienceLastAction({ label: 'played on Spotify' })).toBe(
      null
    );
    expect(describeAudienceLastAction({ label: '  ' })).toBeNull();
  });
});

it.each([0, 1, 20, 5000])(
  'matches all saved filter counts to %i invented rows',
  size => {
    const rows = Array.from({ length: size }, (_, index) => ({
      type: ['email', 'sms', 'anonymous', 'customer', 'spotify'][index % 5]!,
      day: index % 2 ? '2026-12-23' : null,
      count: 1,
    }));
    const filters = {
      all: rows,
      identified: rows.filter(r => r.type !== 'anonymous'),
      contacts: rows.filter(r => ['email', 'sms'].includes(r.type)),
      anonymous: rows.filter(r => r.type === 'anonymous'),
    };
    for (const view of [
      'identified',
      'all',
      'anonymous',
      'contacts',
    ] as const) {
      const result = summarizeAudience(rows, view, NOW);
      expect(result.counts[view]).toBe(filters[view].length);
      expect(result.peopleCount).toBe(filters[view].length);
      expect(result.growth.at(-1)).toBe(result.peopleCount);
      expect(result.baseline).toBe(filters[view].filter(r => !r.day).length);
    }
  }
);

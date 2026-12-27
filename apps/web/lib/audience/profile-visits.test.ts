import { describe, expect, it } from 'vitest';
import { deriveIntentLevel } from '@/app/api/audience/lib/audience-utils';
import {
  meetsVisitThreshold,
  readProfileVisits,
  visitSummary,
} from './profile-visits';

describe('audience profile visit readings', () => {
  it.each([
    ['track', 'Opened a song link'],
    ['release', 'Opened a release link'],
    ['sound', 'Opened a sound link'],
    ['video', 'Opened a video link'],
    ['shop', 'Opened a shop link'],
  ])(
    'identifies a %s tap without inferring an arrival',
    (contentType, label) => {
      const latestActions = [
        {
          label: 'Tapped',
          eventType: 'link_clicked',
          properties: { contentType },
        },
      ];
      expect(visitSummary({ visits: 0, latestActions })).toBe(label);
      expect(visitSummary({ visits: 9, latestActions })).toBe('9 visits');
    }
  );

  it('recognizes a sounds page before its associated release and a shop redirect', () => {
    const eventType = 'content_checked_out';
    expect(
      visitSummary({
        visits: 0,
        latestActions: [
          {
            eventType,
            label: 'Tapped',
            sourceLabel: 'Sounds Page',
            objectType: 'release',
          },
        ],
      })
    ).toBe('Opened a sound link');
    expect(
      visitSummary({
        visits: 0,
        latestActions: [
          { eventType: 'link_clicked', label: 'Tapped', platform: 'shopify' },
        ],
      })
    ).toBe('Opened a shop link');
  });

  it('does not treat an untyped listen tap as proof of a song page', () => {
    expect(
      visitSummary({
        visits: 0,
        latestActions: [
          {
            eventType: 'content_checked_out',
            label: 'Listened',
            platform: 'spotify',
          },
        ],
      })
    ).toBeUndefined();
    expect(readProfileVisits(null)).toEqual({
      state: 'unreported',
      reason: 'unknown',
    });
    expect(deriveIntentLevel(null, 2)).toBe('high');
  });

  it.each([
    [0, false, false, 'low'],
    [1, false, false, 'low'],
    [2, true, false, 'medium'],
    [3, true, true, 'high'],
  ] as const)(
    'classifies %i measured or missing visits',
    (count, returning, frequent, intent) => {
      const reading = readProfileVisits(count);
      expect(meetsVisitThreshold(reading, 'returning')).toBe(returning);
      expect(meetsVisitThreshold(reading, 'frequent')).toBe(frequent);
      expect(deriveIntentLevel(count, 0)).toBe(intent);
    }
  );
});

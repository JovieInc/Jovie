import { afterEach, describe, expect, it, vi } from 'vitest';
import { demoReleaseDateFromToday } from '@/lib/demo-artist-releases';

const DAY_MS = 24 * 60 * 60 * 1000;
const CHRISTMAS_EVE_2026 = Date.UTC(2026, 11, 24, 22, 0, 0);

function weekday(date: string) {
  return new Date(`${date}T00:00:00.000Z`).getUTCDay();
}

describe('demo release dates counted from today', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.resetModules();
  });

  it('moves a counted date forward to the next Friday', () => {
    expect(demoReleaseDateFromToday(18, CHRISTMAS_EVE_2026)).toBe('2027-01-15');
    expect(demoReleaseDateFromToday(1, CHRISTMAS_EVE_2026)).toBe('2026-12-25');
  });

  it('lands on a Friday no earlier than the counted day, every day of the week', () => {
    for (let offset = 0; offset < 14; offset += 1) {
      const now = CHRISTMAS_EVE_2026 + offset * DAY_MS;
      for (const days of [0, 18, 46, 74]) {
        const date = demoReleaseDateFromToday(days, now);
        const counted = new Date(now + days * DAY_MS)
          .toISOString()
          .slice(0, 10);
        expect(weekday(date)).toBe(5);
        expect(date >= counted).toBe(true);
        expect((Date.parse(date) - Date.parse(counted)) / DAY_MS).toBeLessThan(
          7
        );
      }
    }
  });

  it.each([0, 1, 2, 3, 4, 5, 6])(
    'puts every counted demo release on a Friday (today + %i days)',
    async offset => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(CHRISTMAS_EVE_2026 + offset * DAY_MS);
      vi.resetModules();
      const { DEMO_ARTIST_RELEASES } = await import(
        '@/lib/demo-artist-releases'
      );

      const counted = DEMO_ARTIST_RELEASES.filter(
        release => (release.status ?? 'released') !== 'released'
      );
      expect(counted.map(release => release.slug)).toEqual([
        'paper-satellites',
        'harbour-static',
        'tidewater',
      ]);
      for (const release of counted) {
        expect(weekday(release.releaseDate)).toBe(5);
      }
    }
  );
});

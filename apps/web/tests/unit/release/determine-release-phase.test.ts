import { describe, expect, it } from 'vitest';
import { determineReleasePhase } from '@/lib/discography/release-phase';
import { DATES, FIXED_NOW } from '../fixtures/release-dates';

describe('determineReleasePhase', () => {
  const now = FIXED_NOW;

  it.each([
    ['America/Los_Angeles', '2027-01-08', '2027-01-08T08:00Z'],
    ['America/Los_Angeles', '2027-03-19', '2027-03-19T07:00Z'],
    ['America/Los_Angeles', '2027-11-12', '2027-11-12T08:00Z'],
    ['America/New_York', '2027-01-08', '2027-01-08T05:00Z'],
    ['America/New_York', '2027-03-14', '2027-03-14T05:00Z'],
    ['America/New_York', '2027-03-15', '2027-03-15T04:00Z'],
    ['America/New_York', '2027-11-07', '2027-11-07T04:00Z'],
    ['America/New_York', '2027-11-08', '2027-11-08T05:00Z'],
    ['Europe/London', '2027-03-28', '2027-03-28T00:00Z'],
    ['Europe/London', '2027-03-29', '2027-03-28T23:00Z'],
    ['Europe/London', '2027-10-31', '2027-10-30T23:00Z'],
    ['Europe/London', '2027-11-01', '2027-11-01T00:00Z'],
    ['Europe/London', '2027-07-02', '2027-07-01T23:00Z'],
    ['Pacific/Kiritimati', '2027-01-08', '2027-01-07T10:00Z'],
    [undefined, '2027-01-08', '2027-01-08T05:00Z'],
  ] as const)('turns at midnight in %s on %s', (zone, day, midnight) => {
    const phase = (minutes: number) =>
      determineReleasePhase(
        day,
        '2026-12-01',
        new Date(Date.parse(midnight) + minutes * 60_000),
        zone
      );
    expect(phase(-479)).toBe('revealed');
    expect(phase(-1)).toBe('revealed');
    expect(phase(0)).toBe('released');
  });

  it('returns mystery when revealDate is in the future', () => {
    expect(
      determineReleasePhase(DATES.futureRelease, DATES.futureReveal, now)
    ).toBe('mystery');
  });

  it('returns revealed when revealDate has passed but releaseDate is in the future', () => {
    expect(
      determineReleasePhase(DATES.futureRelease, DATES.pastReveal, now)
    ).toBe('revealed');
  });

  it('returns released when releaseDate has passed', () => {
    expect(determineReleasePhase(DATES.pastRelease, '2025-11-01', now)).toBe(
      'released'
    );
  });

  it('returns mystery when revealDate is null and releaseDate is in the future', () => {
    expect(determineReleasePhase(DATES.futureRelease, null, now)).toBe(
      'mystery'
    );
  });

  it('returns mystery when both dates are null', () => {
    expect(determineReleasePhase(null, null, now)).toBe('mystery');
  });

  it('returns mystery when revealDate is past and releaseDate is null', () => {
    expect(determineReleasePhase(null, DATES.pastReveal, now)).toBe('mystery');
  });

  it('accepts Date objects', () => {
    expect(
      determineReleasePhase(
        new Date(DATES.futureRelease),
        new Date(DATES.futureReveal),
        now
      )
    ).toBe('mystery');
  });

  it('returns released when releaseDate equals now', () => {
    expect(
      determineReleasePhase('2026-04-11T12:00:00Z', DATES.pastReveal, now)
    ).toBe('released');
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getEntitlements } from '@/lib/entitlements/registry';
import { createMockRelease } from '@/tests/test-utils/factories';
import { computeSmartLinkGating } from './smart-link-gating';

const release = {
  ...createMockRelease(),
  status: 'scheduled' as const,
  releaseDate: '2030-02-01',
  revealDate: '2030-01-01',
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2030-01-15'));
});

afterEach(() => vi.useRealTimers());

describe.each(['free', 'pro'] as const)('%s smart links', plan => {
  const futureAccess = getEntitlements(plan).booleans.canAccessFutureReleases;

  it('locks the ordinary release URL before reveal', () => {
    vi.setSystemTime(new Date('2029-12-31'));
    const result = computeSmartLinkGating([release], null, futureAccess);
    expect(result.lockReasons.get(release.id)).toBe('scheduled');
  });

  it('keeps the release URL locked when no pre-release reveal is set', () => {
    const result = computeSmartLinkGating(
      [{ ...release, revealDate: undefined }],
      null,
      futureAccess
    );
    expect(result.lockReasons.get(release.id)).toBe('scheduled');
  });

  it.each(['single', 'music_video'] as const)(
    'opens the revealed %s release URL and independently gates future track links',
    releaseType => {
      const result = computeSmartLinkGating(
        [{ ...release, releaseType, isPublicLink: true }],
        null,
        futureAccess
      );
      expect(result.lockReasons.has(release.id)).toBe(false);
      expect(result.futureTrackLockedIds.has(release.id)).toBe(plan === 'free');
    }
  );

  it('does not unlock a revealed release when publication is blocked', () => {
    const result = computeSmartLinkGating(
      [{ ...release, isPublicLink: false }],
      null,
      futureAccess
    );
    expect(result.lockReasons.get(release.id)).toBe('scheduled');
  });
});

it('keeps the oldest released link inside the cap without counting upcoming links', () => {
  const older = {
    ...createMockRelease({ id: 'older' }),
    releaseDate: '2029-01-01',
  };
  const newer = {
    ...createMockRelease({ id: 'newer' }),
    releaseDate: '2029-02-01',
  };
  const result = computeSmartLinkGating([newer, release, older], 1, false);
  expect(result.lockReasons).toEqual(new Map([['newer', 'cap']]));
  expect(result.futureTrackLockedIds).toEqual(new Set([release.id]));
  expect(result.releasedCount).toBe(2);
  expect(result.unreleasedCount).toBe(1);
});

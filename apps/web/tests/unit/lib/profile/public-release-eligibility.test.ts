import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import { publicReleaseEligibilitySqlPredicate } from '@/lib/profile/public-release-eligibility';
import {
  hasPublicReleaseArtwork,
  isPublicReleaseEligible,
} from '@/lib/profile/public-release-eligibility.shared';
import { DATES, FIXED_NOW } from '../../fixtures/release-dates';

const ARTWORK_URL = 'https://cdn.jov.ie/releases/test-artwork.jpg';

it('admits only explicitly published countdowns without a reveal or provider', () => {
  const song = {
    ...eligibleRelease({
      releaseDate: '2027-01-08',
      revealDate: null,
      hasProviderLinks: false,
      status: 'scheduled',
    }),
    songCountdown: true,
    releaseTimeZone: 'America/Los_Angeles',
  };
  const before = new Date('2027-01-08T07:59Z');
  const options = { requireProviderLinks: true };
  expect(isPublicReleaseEligible(song, before, options)).toBe(true);
  expect(
    isPublicReleaseEligible(song, new Date('2027-01-08T08:00Z'), options)
  ).toBe(true);
  for (const change of [
    { songCountdown: false },
    { status: 'draft' },
    { artworkUrl: null },
    { releaseDate: null },
    { approvalStatus: 'draft' as const },
    { profileVisibility: 'hidden' as const },
  ]) {
    expect(
      isPublicReleaseEligible({ ...song, ...change }, before, options)
    ).toBe(false);
  }
});

function eligibleRelease(
  overrides: Partial<{
    releaseDate: Date | string | null;
    revealDate: Date | string | null;
    artworkUrl: string | null;
    status: string | null;
    deletedAt: Date | string | null;
    hasProviderLinks: boolean;
    approvalStatus:
      | 'draft'
      | 'needs_review'
      | 'approved'
      | 'archived'
      | undefined;
    profileVisibility: 'visible' | 'hidden' | undefined;
  }> = {}
) {
  return {
    releaseDate: DATES.recentRelease,
    revealDate: DATES.pastReveal,
    artworkUrl: ARTWORK_URL,
    hasProviderLinks: true,
    approvalStatus: 'approved' as const,
    profileVisibility: 'visible' as const,
    ...overrides,
  };
}

describe('isPublicReleaseEligible', () => {
  const now = FIXED_NOW;

  it('allows approved releases that meet the public gate', () => {
    expect(isPublicReleaseEligible(eligibleRelease(), now)).toBe(true);
  });

  it('hides draft library approval statuses from public surfaces', () => {
    expect(
      isPublicReleaseEligible(eligibleRelease({ approvalStatus: 'draft' }), now)
    ).toBe(false);
  });

  it('hides needs_review library approval statuses from public surfaces', () => {
    expect(
      isPublicReleaseEligible(
        eligibleRelease({ approvalStatus: 'needs_review' }),
        now
      )
    ).toBe(false);
  });

  it('hides archived library approval statuses from public surfaces', () => {
    expect(
      isPublicReleaseEligible(
        eligibleRelease({ approvalStatus: 'archived' }),
        now
      )
    ).toBe(false);
  });

  it('skips approval checks when approval status is omitted', () => {
    expect(
      isPublicReleaseEligible(
        eligibleRelease({ approvalStatus: undefined }),
        now
      )
    ).toBe(true);
  });

  it('hides releases explicitly hidden from the public profile', () => {
    expect(
      isPublicReleaseEligible(
        eligibleRelease({ profileVisibility: 'hidden' }),
        now
      )
    ).toBe(false);
  });

  it('defaults legacy releases without a visibility override to visible', () => {
    expect(
      isPublicReleaseEligible(
        eligibleRelease({ profileVisibility: undefined }),
        now
      )
    ).toBe(true);
  });

  it('still hides discog draft releases even when approved', () => {
    expect(
      isPublicReleaseEligible(
        eligibleRelease({ status: 'draft', approvalStatus: 'approved' }),
        now
      )
    ).toBe(false);
  });

  it('lets the phone shelf keep a release that has no picture (JOV-17949)', () => {
    expect(
      isPublicReleaseEligible(eligibleRelease({ artworkUrl: null }), now)
    ).toBe(false);
    expect(
      isPublicReleaseEligible(eligibleRelease({ artworkUrl: null }), now, {
        requireArtwork: false,
      })
    ).toBe(true);
  });
});

describe('publicReleaseEligibilitySqlPredicate', () => {
  it('requires independent profile visibility in the canonical public query', () => {
    const query = new PgDialect().sqlToQuery(
      publicReleaseEligibilitySqlPredicate()
    ).sql;

    expect(query).toContain('"profile_visibility" = \'visible\'');
    expect(query).toContain('"approval_status" = \'approved\'');
  });
});

describe('hasPublicReleaseArtwork', () => {
  it('requires non-empty artwork URLs', () => {
    expect(hasPublicReleaseArtwork(ARTWORK_URL)).toBe(true);
    expect(hasPublicReleaseArtwork('   ')).toBe(false);
    expect(hasPublicReleaseArtwork(null)).toBe(false);
  });
});

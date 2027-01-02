import { describe, expect, it } from 'vitest';
import {
  CLAIM_VERIFICATION_SCHEMA,
  CLAIM_VERIFICATION_SETTINGS_KEY,
} from '@/lib/claim/claim-verification';
import {
  PROFILE_VISIBILITY_LABEL,
  profileVisibility,
} from './profile-visibility';

const claimSettings = (status: string) => ({
  [CLAIM_VERIFICATION_SETTINGS_KEY]: {
    schema: CLAIM_VERIFICATION_SCHEMA,
    status,
    spotifyArtistId: 'test-artist',
    requestedAt: '2026-12-01T00:00:00.000Z',
    reach: {},
  },
});

describe('profileVisibility', () => {
  it('keeps public, waiting and private apart', () => {
    const waiting = claimSettings('pending_verification');
    expect(profileVisibility({ isPublic: true })).toBe('public');
    expect(profileVisibility({ isPublic: false, settings: waiting })).toBe(
      'pending'
    );
    expect(profileVisibility({ isPublic: false, settings: {} })).toBe(
      'private'
    );
    expect(
      profileVisibility({
        isPublic: false,
        settings: claimSettings('taken_down'),
      })
    ).toBe('private');
    // An unknown state never reads as public.
    expect(profileVisibility({})).toBe('private');
    expect(new Set(Object.values(PROFILE_VISIBILITY_LABEL)).size).toBe(3);
  });
});

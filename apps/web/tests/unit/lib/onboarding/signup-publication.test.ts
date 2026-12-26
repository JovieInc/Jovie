import { beforeEach, expect, it, vi } from 'vitest';
import {
  buildSelfServeClaimProof,
  readClaimVerification,
} from '@/lib/claim/claim-verification';
import {
  buildOnboardingSettings,
  resolveSignupArtist,
} from '@/lib/onboarding/claim-profile-settings';
import { emptyOnboardingProfileDraft } from '@/lib/onboarding/profile-draft';
import { profilePublication } from '@/lib/profile/publication';

const searchArtists = vi.hoisted(() => vi.fn());
vi.mock('@/lib/spotify', () => ({ spotifyClient: { searchArtists } }));
const current = {
  creatorType: 'artist',
  displayName: 'Invented Name',
  isPublic: true,
  settings: { signupMatch: { id: 'previous', followers: 2 } },
};
beforeEach(() =>
  searchArtists.mockResolvedValue([
    {
      spotifyId: 'FictionalSun0000000001',
      name: 'Fictional Sun',
      followerCount: 50000,
    },
  ])
);
it.each([
  'Fictional Sun',
  'FíctionálSun',
  'Fictional Sun Official',
  'Fіctіоnаl Sυn',
])('withdraws a live musician on rename to %s', async displayName => {
  const updated = await profilePublication({ current, displayName });
  expect(updated.isPublic).toBe(false);
  expect(readClaimVerification(updated.settings)).toMatchObject({
    proofOnly: true,
    status: 'pending_verification',
    spotifyArtistId: 'FictionalSun0000000001',
  });
});
it('leaves a photographer with the same name public', async () => {
  const updated = await profilePublication({
    current: { ...current, creatorType: 'creator', settings: {} },
    displayName: 'Fictional Sun',
  });
  expect(updated).toEqual({});
  expect(searchArtists).not.toHaveBeenCalled();
});
it('does not treat a near miss as an exact match', async () => {
  expect(
    await profilePublication({ current, displayName: 'Fictional Sunrise' })
  ).toEqual({});
});
it('does not request proof for a server-confirmed small artist', () => {
  expect(
    buildSelfServeClaimProof({
      settings: {},
      spotifyArtistId: 'invented',
      artistName: 'Invented',
      followers: 49999,
      proofCode: 'jovie-verify-abcdefghjk',
      now: new Date(),
    })
  ).toBeNull();
});

it.each(['artist', 'author', 'creator'] as const)(
  'checks a skipped Spotify selection for the %s role',
  async activeRole => {
    const state = {
      profileDraft: { ...emptyOnboardingProfileDraft(), activeRole },
      scratchName: 'Fíctіоnаl Sυn Official',
      artist: null,
      handle: 'testmoon',
      socialLinks: [],
      interviewSignals: [],
    };
    const selection = await resolveSignupArtist(state);
    const settings = buildOnboardingSettings(
      {},
      state,
      'conversation',
      new Date(),
      selection.verification,
      true
    );
    expect(await profilePublication({ current: null, settings })).toEqual({
      isPublic: activeRole !== 'artist',
    });
    expect(selection.matchedArtist).toBeNull();
  }
);

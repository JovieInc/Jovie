import { beforeEach, expect, it, vi } from 'vitest';
import {
  buildSelfServeClaimProof,
  readClaimVerification,
} from '@/lib/claim/claim-verification';
import { buildOnboardingSettings } from '@/lib/onboarding/claim-profile-settings';
import { emptyOnboardingProfileDraft } from '@/lib/onboarding/profile-draft';
import {
  checkSignupName,
  resolveSignupArtist,
} from '@/lib/onboarding/signup-artist.server';
import { publicationForEdit } from '@/lib/profile/publication-for-edit';

const searchArtists = vi.hoisted(() => vi.fn());
const lookupArtistReach = vi.hoisted(() => vi.fn());
vi.mock('@/lib/claim/artist-reach.server', () => ({ lookupArtistReach }));
vi.mock('@/lib/claim/claim-verification.server', () => ({ lookupArtistReach }));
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
  const updated = await publicationForEdit({ current, displayName });
  expect(updated.isPublic).toBe(false);
  expect(readClaimVerification(updated.settings)).toMatchObject({
    proofOnly: true,
    status: 'pending_verification',
    spotifyArtistId: 'FictionalSun0000000001',
  });
});
it('leaves a photographer with the same name public', async () => {
  const updated = await publicationForEdit({
    current: { ...current, creatorType: 'creator', settings: {} },
    displayName: 'Fictional Sun',
  });
  expect(updated).toEqual({});
  expect(searchArtists).not.toHaveBeenCalled();
});
it('does not treat a near miss as an exact match', async () => {
  expect(
    await publicationForEdit({ current, displayName: 'Fictional Sunrise' })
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
    expect(searchArtists).toHaveBeenCalledTimes(
      activeRole === 'artist' ? 1 : 0
    );
    const settings = buildOnboardingSettings(
      {},
      state,
      'conversation',
      new Date(),
      selection.verification,
      true
    );
    expect(await publicationForEdit({ current: null, settings })).toEqual({
      isPublic: activeRole !== 'artist',
    });
    expect(selection.matchedArtist).toBeNull();
  }
);

it('blocks Go Live on an unresolved name', async () => {
  expect(
    await publicationForEdit({
      current: {
        ...current,
        isPublic: false,
        settings: {
          claimNameHold: {
            name: 'Invented Moon',
            requestedAt: new Date().toISOString(),
          },
        },
      },
      ownerRequest: true,
    })
  ).toEqual({ isPublic: false });
});

it('shares three seconds across search and reach and aborts the outstanding call', async () => {
  vi.useFakeTimers();
  const timer = vi.spyOn(AbortSignal, 'timeout').mockImplementation(ms => {
    const deadline = new AbortController();
    setTimeout(deadline.abort.bind(deadline), ms);
    return deadline.signal;
  });
  try {
    searchArtists.mockImplementationOnce(async () => {
      await new Promise(resolve => setTimeout(resolve, 2500));
      return [{ name: 'Invented Moon', spotifyId: 'moon', followerCount: 0 }];
    });
    lookupArtistReach.mockImplementationOnce(() => new Promise(() => {}));
    const result = checkSignupName('Invented Moon');
    await vi.dynamicImportSettled();
    await vi.advanceTimersByTimeAsync(2500);
    await vi.dynamicImportSettled();
    expect(lookupArtistReach).toHaveBeenCalledOnce();
    const signal = lookupArtistReach.mock.calls[0][1];
    await vi.advanceTimersByTimeAsync(499);
    expect(signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toBeUndefined();
    expect(signal.aborted).toBe(true);
    expect(timer).toHaveBeenCalledExactlyOnceWith(3000);
  } finally {
    timer.mockRestore();
    vi.useRealTimers();
  }
});

it('checks a matched artist once without searching', async () => {
  lookupArtistReach.mockResolvedValueOnce({
    followers: 400,
    name: 'Invented Moon',
  });
  const selection = await resolveSignupArtist({
    artist: {
      id: 'moon',
      name: 'Invented Moon',
      url: 'https://open.spotify.com/artist/moon',
      imageUrl: null,
      followers: 1,
      popularity: 1,
      genres: [],
    },
    handle: 'moon',
    socialLinks: [],
    interviewSignals: [],
  });
  expect(selection.verification?.reach).toBe(400);
  expect(lookupArtistReach).toHaveBeenCalledOnce();
  expect(searchArtists).not.toHaveBeenCalled();
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  requiresProof: vi.fn(),
  invalidateProfileCache: vi.fn(),
  invalidateProxyUserStateCache: vi.fn(),
  isHandleUniqueViolation: vi.fn(() => false),
  markWaitlistSignedUpInTx: vi.fn(),
  withDbSessionTx: vi.fn(),
}));

vi.mock('@/lib/waitlist/golden-path-admission.server', () => ({
  requiresProofBeforePublic: mocks.requiresProof,
}));
vi.mock('@/lib/auth/session', () => ({
  withDbSessionTx: mocks.withDbSessionTx,
}));
vi.mock('@/lib/auth/proxy-state', () => ({
  invalidateProxyUserStateCache: mocks.invalidateProxyUserStateCache,
}));
vi.mock('@/lib/cache/profile', () => ({
  invalidateProfileCache: mocks.invalidateProfileCache,
}));
vi.mock('@/lib/errors/onboarding', () => ({
  isHandleUniqueViolation: mocks.isHandleUniqueViolation,
}));
vi.mock('@/lib/waitlist/signup', () => ({
  markWaitlistSignedUpInTx: mocks.markWaitlistSignedUpInTx,
}));
vi.mock('@/lib/db/schema/auth', () => ({
  users: {
    activeProfileId: 'users.activeProfileId',
    id: 'users.id',
    userStatus: 'users.userStatus',
  },
}));
vi.mock('@/lib/db/schema/profiles', () => ({
  creatorProfiles: {
    id: 'profiles.id',
    isClaimed: 'profiles.isClaimed',
    onboardingCompletedAt: 'profiles.onboardingCompletedAt',
    updatedAt: 'profiles.updatedAt',
    userId: 'profiles.userId',
    usernameNormalized: 'profiles.usernameNormalized',
  },
  userProfileClaims: 'userProfileClaims',
}));

function makeTx(selectResults: unknown[][]) {
  const limit = vi.fn(async () => selectResults.shift() ?? []);
  const query = {
    for: vi.fn(() => ({ limit })),
    limit,
    orderBy: vi.fn(() => ({ limit })),
  };
  const select = vi.fn(() => ({
    from: vi.fn(() => ({ where: vi.fn(() => query) })),
  }));

  const updateValues: unknown[] = [];
  const returning = vi.fn(async () => [{ id: 'profile-1' }]);
  const update = vi.fn(() => ({
    set: vi.fn((values: unknown) => {
      updateValues.push(values);
      return { where: vi.fn(() => ({ returning })) };
    }),
  }));

  const insertValues: unknown[] = [];
  const insert = vi.fn(() => ({
    values: vi.fn((values: unknown) => {
      insertValues.push(values);
      return {
        onConflictDoNothing: vi.fn(async () => undefined),
        returning: vi.fn(async () => [{ id: 'profile-1' }]),
      };
    }),
  }));

  return { insert, insertValues, select, update, updateValues };
}

describe('completeMobileProfile', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.invalidateProfileCache.mockResolvedValue(undefined);
    mocks.invalidateProxyUserStateCache.mockResolvedValue(undefined);
    mocks.markWaitlistSignedUpInTx.mockResolvedValue({ entryId: null });
  });

  it('updates an owned partial profile and completes canonical account state atomically', async () => {
    const partialProfile = {
      claimedAt: null,
      id: 'profile-1',
      isClaimed: false,
      onboardingCompletedAt: null,
      usernameNormalized: 'old-handle',
    };
    const tx = makeTx([
      [
        {
          activeProfileId: 'profile-1',
          id: 'app-user-1',
          userStatus: 'waitlist_approved',
        },
      ],
      [partialProfile],
      [],
    ]);
    mocks.withDbSessionTx.mockImplementation(async callback => callback(tx));

    const { completeMobileProfile } = await import(
      '@/lib/mobile/complete-profile'
    );
    const result = await completeMobileProfile({
      displayName: '  Tim White  ',
      userId: 'app-user-1',
      username: '@Tim',
    });

    expect(result).toEqual({
      displayName: 'Tim White',
      profileId: 'profile-1',
      username: 'tim',
    });
    expect(tx.updateValues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          displayName: 'Tim White',
          isClaimed: true,
          isPublic: true,
          usernameNormalized: 'tim',
        }),
        expect.objectContaining({
          activeProfileId: 'profile-1',
          userStatus: 'active',
        }),
      ])
    );
    expect(tx.insertValues).toContainEqual({
      creatorProfileId: 'profile-1',
      role: 'owner',
      userId: 'app-user-1',
    });
    expect(mocks.markWaitlistSignedUpInTx).toHaveBeenCalledWith(
      tx,
      'app-user-1'
    );
    expect(mocks.invalidateProxyUserStateCache).toHaveBeenCalledWith(
      'app-user-1'
    );
    expect(mocks.invalidateProfileCache).toHaveBeenCalledWith('old-handle');
    expect(mocks.invalidateProfileCache).toHaveBeenCalledWith('tim');
  });

  it.each(['banned', 'suspended', 'waitlist_pending'])(
    'blocks %s users',
    async userStatus => {
      const tx = makeTx([
        [{ activeProfileId: null, id: 'app-user-1', userStatus }],
      ]);
      mocks.withDbSessionTx.mockImplementation(async callback => callback(tx));

      const { completeMobileProfile } = await import(
        '@/lib/mobile/complete-profile'
      );
      await expect(
        completeMobileProfile({
          displayName: 'Tim White',
          userId: 'app-user-1',
          username: 'tim',
        })
      ).rejects.toMatchObject({ code: 'forbidden' });
      expect(mocks.markWaitlistSignedUpInTx).not.toHaveBeenCalled();
    }
  );

  it('rejects a handle owned by another profile', async () => {
    const tx = makeTx([
      [{ activeProfileId: null, id: 'app-user-1', userStatus: 'active' }],
      [],
      [{ id: 'someone-else' }],
    ]);
    mocks.withDbSessionTx.mockImplementation(async callback => callback(tx));

    const { completeMobileProfile } = await import(
      '@/lib/mobile/complete-profile'
    );
    await expect(
      completeMobileProfile({
        displayName: 'Tim White',
        userId: 'app-user-1',
        username: 'tim',
      })
    ).rejects.toMatchObject({ code: 'handle_taken' });
  });

  it('rejects invalid display names before opening a transaction', async () => {
    const { completeMobileProfile } = await import(
      '@/lib/mobile/complete-profile'
    );
    await expect(
      completeMobileProfile({
        displayName: '   ',
        userId: 'app-user-1',
        username: 'tim',
      })
    ).rejects.toMatchObject({ code: 'invalid_display_name' });
    expect(mocks.withDbSessionTx).not.toHaveBeenCalled();
  });
});

describe.each(['web', 'mobile'])('%s profile publication', platform => {
  it.each([
    ['large artist without proof', 100000, true, false],
    ['large artist with admission only', 100000, false, false],
    ['verified large artist', 100000, true, true],
    ['selection only', 1200, true, false],
    ['approved ordinary artist', 1200, false, true],
    ['automatic admission', 1200, true, false],
    ['open request', 1200, false, false],
    ['already public', 100000, true, undefined],
    ['owner opted out', 1200, false, undefined],
  ] as const)(
    '%s',
    async (scenario, spotifyFollowers, needsProof, expected) => {
      const { buildClaimVerificationRequest, isPublicationPending } =
        await import('@/lib/claim/claim-verification');
      const open = scenario === 'open request';
      const verified = scenario === 'verified large artist';
      const selected = scenario === 'selection only';
      const profile = {
        id: 'profile-1',
        userId: 'user-1',
        usernameNormalized: 'lunascape',
        isPublic: scenario === 'already public',
        ownerPublicationChoice: scenario === 'owner opted out' ? false : null,
        spotifyId: open || selected ? null : 'artist-id',
        spotifyFollowers,
        settings:
          open || verified
            ? {
                claimVerification: {
                  ...buildClaimVerificationRequest({
                    spotifyArtistId: 'artist-id',
                    artistName: 'Artist',
                    reach: spotifyFollowers,
                    paid: true,
                    now: new Date(),
                  }),
                  ...(verified ? { status: 'verified' } : {}),
                },
              }
            : selected
              ? { onboarding: { selectedSpotifyArtistId: 'artist-id' } }
              : {},
      };
      expect(isPublicationPending(profile.settings)).toBe(open);
      const tx = makeTx([
        [{ id: 'user-1', activeProfileId: profile.id, userStatus: 'active' }],
        [profile],
        [],
      ]);
      mocks.requiresProof.mockReset().mockResolvedValue(needsProof);
      if (platform === 'mobile') {
        mocks.withDbSessionTx.mockImplementation(async callback =>
          callback(tx)
        );
        const { completeMobileProfile } = await import(
          '@/lib/mobile/complete-profile'
        );
        await completeMobileProfile({
          userId: 'user-1',
          username: 'lunascape',
          displayName: 'Artist',
        });
      } else {
        const { updateExistingProfile } = await import(
          '@/app/onboarding/actions/profile-setup'
        );
        await updateExistingProfile(
          tx as unknown as Parameters<typeof updateExistingProfile>[0],
          profile as Parameters<typeof updateExistingProfile>[1],
          'lunascape',
          'Artist',
          'lunascape'
        );
      }
      const write = tx.updateValues[0] as Record<string, unknown>;
      expect(write.isClaimed).toBe(true);
      expect(write.isPublic).toBe(expected);
      if (scenario === 'automatic admission')
        expect(mocks.requiresProof).toHaveBeenCalledWith('user-1', tx);
    }
  );
});

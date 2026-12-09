import { describe, expect, it } from 'vitest';
import { PRIVATE_LAUNCH_FIXTURE } from '@/lib/synthetic/private-launch-fixture.mts';
import {
  isReservedPublicProfileIdentity,
  isTokenBackedClaimEligibleIdentity,
} from './public-profile-identity-policy';
import {
  filterPublicDiscoveryIdentities,
  getPublicProfileDiscoveryExclusionReason,
  getPublicProfileIndexingExclusionReason,
  getPublicProfileRobots,
  isPublicProfileDiscoveryEligible,
  isPublicProfileIndexable,
  PUBLIC_PROFILE_PRODUCTION_CANARY_HANDLE,
} from './public-profile-indexing-policy';

describe('public profile indexing policy', () => {
  it.each([
    ['dualipa', 'fabricated_identity_fixture'],
    ['taylorswift', 'fabricated_identity_fixture'],
    ['testartist', 'legacy_claim_fixture'],
    ['authqaprod', 'production_canary'],
    ['e2e-test-user', 'qa_auth_fixture'],
    ['unfazed', 'capture_profile_fixture'],
    ['e2eclaimartist', 'claim_flow_fixture'],
  ] as const)('excludes verified synthetic handle %s', (handle, reason) => {
    expect(getPublicProfileIndexingExclusionReason(handle)).toBe(reason);
    expect(isPublicProfileIndexable(handle)).toBe(false);
  });

  it('normalizes exact synthetic handles before matching', () => {
    expect(getPublicProfileIndexingExclusionReason('  AuthQaProd ')).toBe(
      'production_canary'
    );
  });

  it.each([
    'tim',
    'realtestartist',
    'dualipa-official',
    'authqaprod-music',
    'native-auth-smoke-jov-ie-band',
  ])('does not hide a similarly named real creator: %s', handle => {
    expect(getPublicProfileIndexingExclusionReason(handle)).toBeNull();
    expect(isPublicProfileIndexable(handle)).toBe(true);
  });

  it('defines the production canary as a non-indexed identity', () => {
    expect(PUBLIC_PROFILE_PRODUCTION_CANARY_HANDLE).toBe('authqaprod');
    expect(
      isPublicProfileIndexable(PUBLIC_PROFILE_PRODUCTION_CANARY_HANDLE)
    ).toBe(false);
    expect(
      getPublicProfileRobots(PUBLIC_PROFILE_PRODUCTION_CANARY_HANDLE)
    ).toMatchObject({
      index: false,
      follow: false,
      googleBot: { index: false, follow: false },
    });
  });

  it('keeps the dedicated claim fixture claimable but non-indexable', () => {
    expect(isPublicProfileIndexable('e2eclaimartist')).toBe(false);
    expect(isReservedPublicProfileIdentity('e2eclaimartist')).toBe(true);
  });

  it('reserves only the launch fixture handle and disallows normal token entry and discovery', () => {
    const handle = PRIVATE_LAUNCH_FIXTURE.handle;
    expect(isReservedPublicProfileIdentity(handle)).toBe(true);
    expect(isReservedPublicProfileIdentity(`${handle}-band`)).toBe(false);
    expect(isTokenBackedClaimEligibleIdentity(handle)).toBe(false);
    expect(isPublicProfileIndexable(handle)).toBe(false);
  });

  it('provides indexable metadata for legitimate profiles', () => {
    expect(getPublicProfileRobots('tim')).toMatchObject({
      index: true,
      follow: true,
      googleBot: { index: true, follow: true },
    });
  });

  // -------------------------------------------------------------------------
  // JOV-6126: QA machine-handle shapes must stay non-indexable even when the
  // profile row has been claimed by an automated Clerk test user. Shape-matched
  // (not exact-listed) so newly provisioned QA identities fail closed.
  // -------------------------------------------------------------------------

  it.each([
    'tmoc0g1x9dwmk71',
    'tmoc209131l1r6w',
    'tmoc46fryq6bfjq',
    'tmoc5lql8bre49o',
    'tmoc9mm7xfvx02c',
  ])('excludes a claimed Clerk-test machine handle: %s', handle => {
    expect(getPublicProfileIndexingExclusionReason(handle)).toBe(
      'qa_machine_handle'
    );
    expect(isPublicProfileIndexable(handle)).toBe(false);
  });

  it('excludes machine handles by shape regardless of claimed state', () => {
    // The exact-handle reservation registry does not list these; only the
    // shape rule covers them. Claimed state is not an input to this check.
    expect(isReservedPublicProfileIdentity('tmoc0g1x9dwmk71')).toBe(false);
    expect(isPublicProfileIndexable('tmoc0g1x9dwmk71')).toBe(false);
  });

  it('excludes profile shape variants matching the QA machine-handle pattern', () => {
    // Future QA runs may mint different suffixes; the shape must keep holding.
    expect(isPublicProfileIndexable('tmoczzzzzzzzzzzz1')).toBe(false);
    expect(isPublicProfileIndexable('Tmoc0G1X9DWMK71')).toBe(false);
  });

  it.each([
    ['tmoc0g1x9dwmk71', 'gp moc+clerk test'],
    ['tmoc209131l1r6w', 'GP MOC+CLERK TEST'],
    ['tim', 'Real Name +clerk test'],
  ])(
    'excludes by Clerk-test display name even without the handle shape: %s',
    (handle, displayName) => {
      expect(isPublicProfileIndexable(handle, displayName)).toBe(false);
      expect(getPublicProfileRobots(handle, displayName)).toMatchObject({
        index: false,
        follow: false,
      });
    }
  );

  it('keeps legitimate creators indexable alongside the display-name check', () => {
    expect(isPublicProfileIndexable('tim', 'Tim White')).toBe(true);
    expect(isPublicProfileIndexable('realartist', '')).toBe(true);
    expect(isPublicProfileIndexable('realartist', null)).toBe(true);
    expect(isPublicProfileIndexable('realartist', undefined)).toBe(true);
  });

  it('does not hide similarly named real creators that fail the machine-handle shape', () => {
    // Too short, wrong prefix, or non-base36 tails must never be excluded.
    expect(isPublicProfileIndexable('tmoc123456789')).toBe(true);
    expect(isPublicProfileIndexable('tmoc')).toBe(true);
    expect(isPublicProfileIndexable('tmoc-artist')).toBe(true);
    expect(isPublicProfileIndexable('tmoc123456789abc!', 'Tim White')).toBe(
      true
    );
    expect(isPublicProfileIndexable('tim', 'gp mock +clerk testing')).toBe(
      true
    );
  });
});

describe('public profile discovery eligibility (JOV-6260)', () => {
  const realisticTestAccount = {
    handle: 'jordanmiles',
    displayName: 'Jordan Miles',
    isPublic: true,
    ownerEmail: 'e2e+jordan@example.com',
  } as const;

  const privateProfile = {
    handle: 'privateband',
    displayName: 'Private Band',
    isPublic: false,
    ownerEmail: 'hello@privateband.com',
  } as const;

  const unpublishedProfile = {
    handle: 'newrelease',
    displayName: 'New Release',
    isPublic: false,
    ownerEmail: 'manager@newrelease.studio',
  } as const;

  const eligibleArtist = {
    handle: 'tim',
    displayName: 'Tim White',
    isPublic: true,
    ownerEmail: 'tim@timwhite.audio',
  } as const;

  const eligibleNonArtist = {
    handle: 'truecrimedaily',
    displayName: 'True Crime Daily',
    isPublic: true,
    ownerEmail: 'studio@truecrimedaily.com',
  } as const;

  it('excludes a test account with realistic fields by owner email, not handle prefix', () => {
    expect(getPublicProfileIndexingExclusionReason('jordanmiles')).toBeNull();
    expect(isPublicProfileIndexable('jordanmiles', 'Jordan Miles')).toBe(true);
    expect(getPublicProfileDiscoveryExclusionReason(realisticTestAccount)).toBe(
      'test_account_email'
    );
    expect(isPublicProfileDiscoveryEligible(realisticTestAccount)).toBe(false);
  });

  it('excludes private and newly unpublished profiles even with realistic fields', () => {
    expect(isPublicProfileDiscoveryEligible(privateProfile)).toBe(false);
    expect(getPublicProfileDiscoveryExclusionReason(privateProfile)).toBe(
      'private_or_unpublished'
    );
    expect(isPublicProfileDiscoveryEligible(unpublishedProfile)).toBe(false);
  });

  it('keeps eligible real artists and eligible real non-artists discoverable', () => {
    expect(isPublicProfileDiscoveryEligible(eligibleArtist)).toBe(true);
    expect(
      isPublicProfileDiscoveryEligible(eligibleNonArtist, {
        requirePublication: true,
      })
    ).toBe(true);
  });

  it('excludes claimed public placeholder identities from publication catalogs', () => {
    expect(
      getPublicProfileDiscoveryExclusionReason(
        { handle: 'ti89m', displayName: 'ti89m', isPublic: true },
        { requirePublication: true }
      )
    ).toBe('placeholder_identity');
    expect(
      getPublicProfileDiscoveryExclusionReason(
        { handle: 'hello', displayName: '', isPublic: true },
        { requirePublication: true }
      )
    ).toBe('placeholder_identity');
    expect(
      isPublicProfileDiscoveryEligible(
        {
          handle: 'tim',
          displayName: 'Tim White',
          isPublic: true,
          ownerEmail: 'tim@timwhite.audio',
        },
        { requirePublication: true }
      )
    ).toBe(true);
  });

  it('fails closed when listing requires publication and the source omitted it', () => {
    expect(
      isPublicProfileDiscoveryEligible(
        { handle: 'tim', displayName: 'Tim White' },
        { requirePublication: true }
      )
    ).toBe(false);
    expect(
      getPublicProfileDiscoveryExclusionReason(null, {
        requirePublication: true,
      })
    ).toBe('unknown_identity');
  });

  it('does not treat a similarly named real creator email as a test account', () => {
    expect(
      isPublicProfileDiscoveryEligible({
        handle: 'e2estudio',
        displayName: 'E2E Studio',
        isPublic: true,
        ownerEmail: 'booking@e2estudio.com',
      })
    ).toBe(true);
  });

  it('filters listing catalogs with one shared predicate', () => {
    const catalog = filterPublicDiscoveryIdentities([
      realisticTestAccount,
      privateProfile,
      unpublishedProfile,
      eligibleArtist,
      eligibleNonArtist,
      {
        handle: 'tmoc0g1x9dwmk71',
        displayName: 'Jordan Miles',
        isPublic: true,
        ownerEmail: 'jordan@miles.audio',
      },
      {
        handle: 'cleanhandle',
        displayName: 'gp moc+clerk test',
        isPublic: true,
        ownerEmail: 'jordan@miles.audio',
      },
    ]);

    expect(catalog.map(identity => identity.handle)).toEqual([
      'tim',
      'truecrimedaily',
    ]);
  });

  it('returns no identities when the eligibility source is unavailable', () => {
    expect(filterPublicDiscoveryIdentities(undefined)).toEqual([]);
    expect(filterPublicDiscoveryIdentities(null)).toEqual([]);
  });
});

describe('JOV-6126 reopen: unresolved platform IDs and empty profiles', () => {
  it.each(['artist_5k9ywwwkldouuicvijstpl', 'artist_1vj0brinolxrtjuazoujdt'])(
    'excludes unresolved Spotify artist-ID handle %s from indexing',
    handle => {
      expect(getPublicProfileIndexingExclusionReason(handle)).toBe(
        'unresolved_platform_id_handle'
      );
      expect(
        getPublicProfileIndexingExclusionReason(handle.toUpperCase())
      ).toBe('unresolved_platform_id_handle');
      expect(isPublicProfileIndexable(handle, 'Dave Edwards')).toBe(false);
      expect(getPublicProfileRobots(handle, 'Dave Edwards')).toMatchObject({
        index: false,
        follow: false,
      });
    }
  );

  it.each([
    'artist',
    'artist_name',
    'artist_official',
    'artist-5k9ywwwkldouuicvijstpl',
  ])(
    'keeps human handles that only resemble the platform-ID shape: %s',
    handle => {
      expect(getPublicProfileIndexingExclusionReason(handle)).toBeNull();
    }
  );

  const emptyProfile = {
    handle: 'crisrosa',
    displayName: 'Cris Rosa',
    isPublic: true,
    ownerEmail: 'cris@rosa.audio',
    hasPublicRelease: false,
  } as const;

  it('excludes empty profiles from publication catalogs', () => {
    expect(
      getPublicProfileDiscoveryExclusionReason(emptyProfile, {
        requirePublication: true,
      })
    ).toBe('empty_profile');
    expect(filterPublicDiscoveryIdentities([emptyProfile])).toEqual([]);
  });

  it('keeps profiles with a release, or with unknown release state, eligible', () => {
    expect(
      filterPublicDiscoveryIdentities([
        { ...emptyProfile, hasPublicRelease: true },
        {
          ...emptyProfile,
          handle: 'unknownstate',
          hasPublicRelease: undefined,
        },
      ]).map(identity => identity.handle)
    ).toEqual(['crisrosa', 'unknownstate']);
  });

  it('does not apply the empty-profile rule to direct profile access', () => {
    expect(isPublicProfileDiscoveryEligible(emptyProfile)).toBe(true);
  });
});

describe('explicit profile searchability', () => {
  const identity = {
    handle: 'realartist',
    displayName: 'Real Artist',
    isPublic: true,
  };

  it('preserves legacy discovery when no owner choice has been stored', () => {
    for (const settings of [undefined, null, {}, { marketing_emails: false }]) {
      expect(
        filterPublicDiscoveryIdentities([{ ...identity, settings }])
      ).toHaveLength(1);
    }
  });

  it('keeps unlisted profiles out of discovery without denying their direct public identity', () => {
    const unlisted = { ...identity, settings: { searchable: false } };
    expect(filterPublicDiscoveryIdentities([unlisted])).toEqual([]);
    expect(isPublicProfileDiscoveryEligible(unlisted)).toBe(true);
    expect(
      getPublicProfileDiscoveryExclusionReason(unlisted, {
        requireSearchability: true,
      })
    ).toBe('unlisted');
  });

  it.each([null, 'false', 0, 1, [], {}])(
    'fails closed on an invalid explicit searchability value %s',
    searchable => {
      expect(
        filterPublicDiscoveryIdentities([
          { ...identity, settings: { searchable } },
        ])
      ).toEqual([]);
    }
  );

  it.each(['invalid', true, false, 0, 1, []])(
    'fails closed on malformed settings %s',
    settings => {
      expect(
        filterPublicDiscoveryIdentities([{ ...identity, settings }])
      ).toEqual([]);
    }
  );

  it('lists an explicitly searchable public profile but never a private one', () => {
    expect(
      filterPublicDiscoveryIdentities([
        { ...identity, settings: { searchable: true } },
      ])
    ).toHaveLength(1);
    expect(
      filterPublicDiscoveryIdentities([
        { ...identity, isPublic: false, settings: { searchable: true } },
      ])
    ).toEqual([]);
  });
});

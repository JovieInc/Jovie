import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReleaseProfileContext } from '@/lib/releases/release-types';

const APP_USER_ID = '11111111-1111-4111-8111-111111111111';
const OWN_PROFILE_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_PROFILE_ID = '33333333-3333-4333-8333-333333333333';

const mocks = vi.hoisted(() => ({
  getDashboardDataEssential: vi.fn(),
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  }),
  getReleasesFromDb: vi.fn(),
  getReleaseForProfileById: vi.fn(),
  getWeeklyReleaseClickCounts: vi.fn(),
  cacheStore: new Map<string, unknown>(),
  withDbSessionTx: vi.fn(),
  getAuthenticatedProfile: vi.fn(),
}));

vi.mock('@/lib/library/profile-visibility.server', () => ({
  getLibraryProfileStateMapForProfile: vi.fn(async () => new Map()),
}));
vi.mock('next/cache', () => ({
  unstable_cache: (fn: () => Promise<unknown>, keyParts: unknown[]) => {
    const cacheKey = JSON.stringify(keyParts);
    return async () => {
      if (mocks.cacheStore.has(cacheKey)) {
        return mocks.cacheStore.get(cacheKey);
      }
      const value = await fn();
      mocks.cacheStore.set(cacheKey, value);
      return value;
    };
  },
}));
vi.mock('next/navigation', () => ({ redirect: mocks.redirect }));
vi.mock('@/app/app/(shell)/dashboard/actions/dashboard-data', () => ({
  getDashboardDataEssential: mocks.getDashboardDataEssential,
}));
vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: vi.fn().mockResolvedValue({ userId: APP_USER_ID }),
}));
vi.mock('@/lib/auth/build-app-shell-signin-url', () => ({
  buildAppShellSignInUrl: vi.fn((path: string) => path),
}));
vi.mock('@/lib/auth/session', () => ({
  withDbSessionTx: mocks.withDbSessionTx,
}));
vi.mock('@/lib/db/queries/shared', () => ({
  getAuthenticatedProfile: mocks.getAuthenticatedProfile,
}));
vi.mock('@/lib/discography/queries', () => ({
  getReleasesForProfile: mocks.getReleasesFromDb,
  getReleaseForProfileById: mocks.getReleaseForProfileById,
}));
vi.mock('@/lib/db/queries/analytics', () => ({
  getWeeklyReleaseClickCounts: mocks.getWeeklyReleaseClickCounts,
  getWeeklyReleaseClickSeries: vi.fn().mockResolvedValue(new Map()),
}));
vi.mock('@/lib/discography/view-models', () => ({
  buildProviderLabels: () => ({}),
}));
vi.mock('@/lib/releases/release-view-models', () => ({
  mapReleaseToViewModel: (
    release: { id: string },
    _providerLabels: unknown,
    profileId: string,
    profileHandle: string
  ) => ({
    id: release.id,
    profileId,
    smartLinkPath: `/${profileHandle}/${release.id}`,
  }),
}));

function context(
  profileId: string,
  profileHandle = 'caller-supplied-handle'
): ReleaseProfileContext {
  return {
    userId: APP_USER_ID,
    profileId,
    profileHandle,
    spotifyId: null,
    appleMusicId: null,
    settings: null,
  };
}

describe('release matrix ownership (JOV-6267)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.cacheStore.clear();
    mocks.getReleasesFromDb.mockResolvedValue([]);
    mocks.getWeeklyReleaseClickCounts.mockResolvedValue(new Map());
    mocks.withDbSessionTx.mockImplementation(async operation =>
      operation({ execute: vi.fn() }, APP_USER_ID)
    );
  });

  it('keeps the route onboarding redirect out of passive owned catalog reads', async () => {
    const { loadReleaseMatrix, loadReleaseMatrixForProfile } = await import(
      '@/lib/releases/release-matrix-loader'
    );
    mocks.getDashboardDataEssential.mockResolvedValue({
      needsOnboarding: true,
      selectedProfile: null,
      creatorProfiles: [],
    });
    mocks.getAuthenticatedProfile.mockResolvedValue({
      id: OWN_PROFILE_ID,
      usernameNormalized: 'canonical-handle',
    });
    mocks.getReleasesFromDb.mockResolvedValue([{ id: 'release-1' }]);

    await expect(
      loadReleaseMatrixForProfile({ profileId: OWN_PROFILE_ID })
    ).resolves.toMatchObject([{ id: 'release-1', profileId: OWN_PROFILE_ID }]);
    expect(mocks.getDashboardDataEssential).not.toHaveBeenCalled();
    expect(mocks.redirect).not.toHaveBeenCalled();

    await expect(loadReleaseMatrix(OWN_PROFILE_ID)).rejects.toThrow(
      'NEXT_REDIRECT:/start'
    );
  });

  it('reads owned release detail and rejects revoked ownership before a cached result', async () => {
    const { loadReleaseEntity, loadReleaseEntityForProfile } = await import(
      '@/lib/releases/release-matrix-loader'
    );
    const params = { profileId: OWN_PROFILE_ID, releaseId: 'release-1' };
    mocks.getAuthenticatedProfile.mockResolvedValue({
      id: OWN_PROFILE_ID,
      usernameNormalized: 'canonical-handle',
    });
    mocks.getReleaseForProfileById.mockResolvedValue({ id: params.releaseId });

    await expect(loadReleaseEntityForProfile(params)).resolves.toMatchObject({
      id: params.releaseId,
      smartLinkPath: '/canonical-handle/release-1',
    });
    const selectedProfile = {
      id: OWN_PROFILE_ID,
      username: 'canonical-handle',
    };
    mocks.getDashboardDataEssential.mockResolvedValue({
      needsOnboarding: false,
      selectedProfile,
      creatorProfiles: [selectedProfile],
    });
    await expect(loadReleaseEntity(params)).resolves.toMatchObject({
      id: params.releaseId,
      smartLinkPath: '/canonical-handle/release-1',
    });
    expect(mocks.getReleaseForProfileById).toHaveBeenCalledTimes(1);

    mocks.getReleaseForProfileById.mockResolvedValueOnce(null);
    await expect(
      loadReleaseEntityForProfile({ ...params, releaseId: 'missing' })
    ).resolves.toBeNull();
    mocks.getAuthenticatedProfile.mockResolvedValue(null);

    await expect(loadReleaseEntityForProfile(params)).rejects.toThrow(
      'Unauthorized'
    );
    expect(mocks.redirect).not.toHaveBeenCalled();
    expect(mocks.getReleaseForProfileById).toHaveBeenCalledTimes(2);
  });

  it('returns an empty matrix for an unowned profile and keeps archived reads strict', async () => {
    const { loadReleaseMatrixForProfile, loadArchivedReleaseMatrixForProfile } =
      await import('@/lib/releases/release-matrix-loader');

    mocks.getAuthenticatedProfile.mockResolvedValue({
      id: OWN_PROFILE_ID,
      usernameNormalized: 'canonical-handle',
    });
    await loadReleaseMatrixForProfile(context(OWN_PROFILE_ID));
    await loadArchivedReleaseMatrixForProfile(context(OWN_PROFILE_ID));

    mocks.getReleasesFromDb.mockClear();
    mocks.getAuthenticatedProfile.mockResolvedValue(null);
    await expect(
      loadReleaseMatrixForProfile(context(OTHER_PROFILE_ID))
    ).resolves.toEqual([]);
    await expect(
      loadArchivedReleaseMatrixForProfile(context(OTHER_PROFILE_ID))
    ).rejects.toThrow('Unauthorized');
    expect(mocks.getReleasesFromDb).not.toHaveBeenCalled();
    expect(mocks.getAuthenticatedProfile).toHaveBeenCalledWith(
      expect.anything(),
      OTHER_PROFILE_ID,
      APP_USER_ID
    );
  });

  it('maps cached releases with the canonical current handle outside the cache entry', async () => {
    const { loadReleaseMatrixForProfile } = await import(
      '@/lib/releases/release-matrix-loader'
    );

    mocks.getAuthenticatedProfile.mockResolvedValue({
      id: OWN_PROFILE_ID,
      usernameNormalized: 'canonical-handle',
    });
    mocks.getReleasesFromDb.mockResolvedValue([{ id: 'release-1' }]);

    const first = await loadReleaseMatrixForProfile(
      context(OWN_PROFILE_ID, 'forged-handle')
    );
    const second = await loadReleaseMatrixForProfile(
      context(OWN_PROFILE_ID, 'another-forged-handle')
    );

    expect(mocks.getReleasesFromDb).toHaveBeenCalledTimes(1);
    expect(first[0]?.smartLinkPath).toBe('/canonical-handle/release-1');
    expect(second[0]?.smartLinkPath).toBe('/canonical-handle/release-1');
  });
});

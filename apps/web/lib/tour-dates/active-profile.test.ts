import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { E2E_DASHBOARD_PROFILE_ID } from '@/lib/app-shell/e2e-dashboard-profile';

const mocks = vi.hoisted(() => ({
  getCachedAuth: vi.fn(),
  getDashboardDataEssential: vi.fn(),
  getTourDatesForProfile: vi.fn(),
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  }),
}));

vi.mock('next/navigation', () => ({ redirect: mocks.redirect }));
vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: mocks.getCachedAuth,
}));
vi.mock('@/app/app/(shell)/dashboard/actions', () => ({
  getDashboardDataEssential: mocks.getDashboardDataEssential,
}));
vi.mock('@/lib/tour-dates/queries', () => ({
  getTourDatesForProfile: mocks.getTourDatesForProfile,
}));

const PROFILE_ID = 'active-profile';

describe('loadTourDatesForActiveProfile', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getCachedAuth.mockResolvedValue({ userId: 'signed-in-user' });
    mocks.getDashboardDataEssential.mockResolvedValue({
      needsOnboarding: false,
      selectedProfile: { id: PROFILE_ID },
    });
  });

  it('warms the active profile without trusting another requested profile', async () => {
    const { loadTourDatesForActiveProfile } = await import(
      '@/app/app/(shell)/dashboard/tour-dates/actions'
    );
    mocks.getTourDatesForProfile.mockResolvedValue([{ id: 'event-1' }]);

    await expect(loadTourDatesForActiveProfile(PROFILE_ID)).resolves.toEqual([
      { id: 'event-1' },
    ]);
    await expect(
      loadTourDatesForActiveProfile('inactive-profile')
    ).resolves.toEqual([]);
    expect(mocks.getTourDatesForProfile).toHaveBeenCalledExactlyOnceWith(
      PROFILE_ID
    );
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it('returns no dates for an unsettled profile and keeps the route redirect', async () => {
    const { loadTourDates, loadTourDatesForActiveProfile } = await import(
      '@/app/app/(shell)/dashboard/tour-dates/actions'
    );
    mocks.getDashboardDataEssential.mockResolvedValue({
      needsOnboarding: true,
      selectedProfile: null,
    });

    await expect(loadTourDatesForActiveProfile(PROFILE_ID)).resolves.toEqual(
      []
    );
    expect(mocks.redirect).not.toHaveBeenCalled();
    expect(mocks.getTourDatesForProfile).not.toHaveBeenCalled();

    await expect(loadTourDates(PROFILE_ID)).rejects.toThrow(
      `NEXT_REDIRECT:${APP_ROUTES.START}`
    );
  });

  it('returns no dates when the active profile is a dashboard fixture', async () => {
    const { loadTourDatesForActiveProfile } = await import(
      '@/app/app/(shell)/dashboard/tour-dates/actions'
    );
    mocks.getDashboardDataEssential.mockResolvedValue({
      needsOnboarding: false,
      selectedProfile: { id: E2E_DASHBOARD_PROFILE_ID },
    });

    await expect(
      loadTourDatesForActiveProfile(E2E_DASHBOARD_PROFILE_ID)
    ).resolves.toEqual([]);
    expect(mocks.getTourDatesForProfile).not.toHaveBeenCalled();
  });

  it('does not return cached success for signed-out and failed dashboard reads', async () => {
    const { loadTourDatesForActiveProfile } = await import(
      '@/app/app/(shell)/dashboard/tour-dates/actions'
    );
    mocks.getCachedAuth.mockResolvedValueOnce({ userId: null });

    await expect(loadTourDatesForActiveProfile(PROFILE_ID)).rejects.toThrow(
      'Unauthorized'
    );
    expect(mocks.getDashboardDataEssential).not.toHaveBeenCalled();

    mocks.getDashboardDataEssential.mockResolvedValue({
      needsOnboarding: true,
      selectedProfile: null,
      dashboardLoadError: { stage: 'core_cache' },
    });
    await expect(loadTourDatesForActiveProfile(PROFILE_ID)).rejects.toThrow(
      'Tour dates are temporarily unavailable'
    );
    expect(mocks.redirect).not.toHaveBeenCalled();
    expect(mocks.getTourDatesForProfile).not.toHaveBeenCalled();
  });
});

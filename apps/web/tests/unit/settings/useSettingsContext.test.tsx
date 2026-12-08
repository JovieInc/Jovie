import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useSettingsContext } from '@/features/dashboard/organisms/useSettingsContext';

const { billingState, authState, billingEnabled } = vi.hoisted(() => ({
  billingState: { plan: 'free' },
  authState: { isLoaded: true, isSignedIn: true },
  billingEnabled: { current: true },
}));

vi.mock('@/app/app/(shell)/dashboard/DashboardDataContext', () => ({
  useDashboardData: () => ({
    avatarQuality: undefined,
    isAdmin: false,
    selectedProfile: null,
  }),
}));

vi.mock('@/hooks/useJovieAuth', () => ({
  useSessionSafe: () => authState,
}));

vi.mock('@/lib/queries', () => ({
  useBillingStatusQuery: (options?: { enabled?: boolean }) => {
    billingEnabled.current = options?.enabled !== false;
    return {
      data: { isPro: true, plan: billingState.plan },
    };
  },
}));

describe('useSettingsContext plan aliases', () => {
  beforeEach(() => {
    billingState.plan = 'free';
    authState.isLoaded = true;
    authState.isSignedIn = true;
  });

  it('defers billing status until the client session is loaded and signed in', () => {
    authState.isLoaded = false;
    authState.isSignedIn = false;
    renderHook(() => useSettingsContext());
    expect(billingEnabled.current).toBe(false);

    authState.isLoaded = true;
    authState.isSignedIn = true;
    renderHook(() => useSettingsContext());
    expect(billingEnabled.current).toBe(true);
  });

  it.each(['max', 'growth'])('grants advanced settings for %s', plan => {
    billingState.plan = plan;

    const { result } = renderHook(() => useSettingsContext());

    expect(result.current.isGrowth).toBe(true);
  });
});

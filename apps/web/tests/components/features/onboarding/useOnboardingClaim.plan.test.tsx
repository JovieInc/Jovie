import { render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearPlanIntent, setPlanIntent } from '@/lib/auth/plan-intent';
import {
  jsonResponse,
  renderClaimHarness,
} from './useOnboardingClaim.test-harness';

const { replaceMock } = vi.hoisted(() => ({
  replaceMock: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    replace: replaceMock,
  }),
}));

vi.mock('@/hooks/useClerkSafe', () => ({
  useAuthSafe: () => ({
    isLoaded: true,
    isSignedIn: true,
    userId: 'user_dev_creator',
  }),
}));

describe('useOnboardingClaim', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  it('continues the selected monthly plan after admission', async () => {
    setPlanIntent('pro', { interval: 'month' });
    try {
      vi.stubGlobal(
        'fetch',
        vi
          .fn()
          .mockResolvedValue(
            jsonResponse({ claimed: 1, readyForCheckout: true })
          )
      );
      render(renderClaimHarness(0));
      await waitFor(() =>
        expect(replaceMock).toHaveBeenCalledWith(
          '/onboarding/checkout?plan=pro&interval=month&source=intent'
        )
      );
    } finally {
      clearPlanIntent();
    }
  });
});

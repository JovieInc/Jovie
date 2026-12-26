import { render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { persistAuthOfferFromSearchParams } from '@/lib/auth/auth-shell-offer';
import {
  clearPlanIntent,
  getPlanIntentRecord,
  setPlanIntent,
} from '@/lib/auth/plan-intent';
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
    clearPlanIntent();
    replaceMock.mockClear();
    vi.unstubAllGlobals();
  });

  async function completeClaim(destination: string) {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(jsonResponse({ claimed: 1, readyForCheckout: true }))
    );
    render(renderClaimHarness(0));
    await waitFor(() => expect(replaceMock).toHaveBeenCalledWith(destination));
    expect(replaceMock).toHaveBeenCalledTimes(1);
  }

  const paidCheckout =
    '/onboarding/checkout?plan=pro&interval=month&source=intent';

  it('keeps the checkout step when email fallback replaces Pro with Free', async () => {
    persistAuthOfferFromSearchParams(
      new URLSearchParams('plan=pro&interval=month&artist_name=Test')
    );
    persistAuthOfferFromSearchParams(
      new URLSearchParams('plan=free&artist_name=Test')
    );
    expect(getPlanIntentRecord()?.plan).toBe('free');
    await completeClaim('/onboarding/checkout');
  });

  it('continues the pricing plan through sign-in and back to a bare start URL', async () => {
    persistAuthOfferFromSearchParams(
      new URLSearchParams('plan=pro&interval=month')
    );
    persistAuthOfferFromSearchParams(new URLSearchParams());
    await completeClaim(paidCheckout);
  });

  it('recovers paid intent from the claim link cookies after reload without session storage', async () => {
    setPlanIntent('pro', { interval: 'month' });
    sessionStorage.removeItem('jovie_plan_intent');
    await completeClaim(paidCheckout);
  });

  it('retains a paid selection when only session storage survives', async () => {
    setPlanIntent('pro', { interval: 'month' });
    document.cookie = 'jovie_plan_intent=; Max-Age=0; path=/';
    document.cookie = 'jovie_billing_interval=; Max-Age=0; path=/';
    await completeClaim(paidCheckout);
  });
});

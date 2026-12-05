import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  dispatchOnboardingAuthCta,
  resetOnboardingAuthCtaListenersForTests,
  subscribeOnboardingAuthCta,
} from '@/lib/auth/onboarding-auth-cta-bridge';

afterEach(() => {
  resetOnboardingAuthCtaListenersForTests();
});

describe('onboarding-auth-cta-bridge', () => {
  it('dispatches to matching subscribers and reports handled', () => {
    const oauth = vi.fn(() => true);
    const email = vi.fn((intent: { kind: string }) => intent.kind === 'email');
    subscribeOnboardingAuthCta(oauth);
    subscribeOnboardingAuthCta(email);

    expect(
      dispatchOnboardingAuthCta({ kind: 'oauth', provider: 'google' })
    ).toBe(true);
    expect(oauth).toHaveBeenCalledWith({ kind: 'oauth', provider: 'google' });
    expect(email).toHaveBeenCalledWith({ kind: 'oauth', provider: 'google' });

    expect(
      dispatchOnboardingAuthCta({
        kind: 'email',
        email: 'user@example.com',
      })
    ).toBe(true);
  });

  it('returns false when nobody handles the intent', () => {
    subscribeOnboardingAuthCta(() => false);
    expect(
      dispatchOnboardingAuthCta({ kind: 'oauth', provider: 'apple' })
    ).toBe(false);
  });

  it('unsubscribes cleanly', () => {
    const listener = vi.fn(() => true);
    const unsubscribe = subscribeOnboardingAuthCta(listener);
    unsubscribe();
    expect(
      dispatchOnboardingAuthCta({ kind: 'oauth', provider: 'google' })
    ).toBe(false);
    expect(listener).not.toHaveBeenCalled();
  });
});

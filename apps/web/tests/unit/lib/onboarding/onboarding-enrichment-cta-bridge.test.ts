import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  dispatchOnboardingEnrichmentCta,
  resetOnboardingEnrichmentCtaListenersForTests,
  subscribeOnboardingEnrichmentCta,
} from '@/lib/onboarding/onboarding-enrichment-cta-bridge';

describe('onboarding-enrichment-cta-bridge', () => {
  beforeEach(() => {
    resetOnboardingEnrichmentCtaListenersForTests();
  });

  it('notifies subscribers and reports handled', () => {
    const listener = vi.fn(() => true);
    subscribeOnboardingEnrichmentCta(listener);

    expect(
      dispatchOnboardingEnrichmentCta({
        kind: 'platform',
        platform: 'instagram',
      })
    ).toBe(true);
    expect(listener).toHaveBeenCalledWith({
      kind: 'platform',
      platform: 'instagram',
    });

    expect(dispatchOnboardingEnrichmentCta({ kind: 'open-social' })).toBe(true);
    expect(dispatchOnboardingEnrichmentCta({ kind: 'open-audience' })).toBe(
      true
    );
  });

  it('returns false when no subscriber handles the intent', () => {
    subscribeOnboardingEnrichmentCta(() => false);
    expect(
      dispatchOnboardingEnrichmentCta({
        kind: 'platform',
        platform: 'tiktok',
      })
    ).toBe(false);
    expect(
      dispatchOnboardingEnrichmentCta({
        kind: 'audience-band',
        band: 'under_500',
      })
    ).toBe(false);
  });

  it('stops notifying after unsubscribe', () => {
    const listener = vi.fn(() => true);
    const unsubscribe = subscribeOnboardingEnrichmentCta(listener);
    unsubscribe();
    expect(dispatchOnboardingEnrichmentCta({ kind: 'open-social' })).toBe(
      false
    );
    expect(dispatchOnboardingEnrichmentCta({ kind: 'open-audience' })).toBe(
      false
    );
    expect(listener).not.toHaveBeenCalled();
  });
});

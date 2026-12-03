import { render } from '@testing-library/react';
import Link from 'next/link';
import { afterEach, describe, expect, it } from 'vitest';
import {
  dispatchOnboardingAuthCta,
  resetOnboardingAuthCtaListenersForTests,
} from '@/lib/auth/onboarding-auth-cta-bridge';
import { useCompactOnboardingAuthNavCta } from './useCompactOnboardingAuthNavCta';

function Harness({ compact }: { compact: boolean }) {
  useCompactOnboardingAuthNavCta(compact);
  return (
    <div>
      <Link href='/signin' data-auth-cta='sign-in'>
        Sign in
      </Link>
      <Link href='/support' data-auth-cta='trouble'>
        Trouble signing in?
      </Link>
    </div>
  );
}

describe('useCompactOnboardingAuthNavCta', () => {
  afterEach(() => {
    resetOnboardingAuthCtaListenersForTests();
  });

  it('activates sign-in and trouble links when compact', () => {
    render(<Harness compact />);
    expect(dispatchOnboardingAuthCta({ kind: 'sign-in' })).toBe(true);
    expect(dispatchOnboardingAuthCta({ kind: 'trouble' })).toBe(true);
  });

  it('ignores nav CTAs when not compact', () => {
    render(<Harness compact={false} />);
    expect(dispatchOnboardingAuthCta({ kind: 'sign-in' })).toBe(false);
  });
});

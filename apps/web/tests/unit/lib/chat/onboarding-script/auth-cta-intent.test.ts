import { describe, expect, it } from 'vitest';
import {
  isOnboardingAuthStepVisible,
  parseAuthStepCtaIntent,
} from '@/lib/chat/onboarding-script/auth-cta-intent';

describe('parseAuthStepCtaIntent', () => {
  it('admits a whole-message email', () => {
    expect(parseAuthStepCtaIntent('user@example.com')).toEqual({
      kind: 'email',
      email: 'user@example.com',
    });
    expect(parseAuthStepCtaIntent('  User@Example.COM  ')).toEqual({
      kind: 'email',
      email: 'User@Example.COM',
    });
  });

  it('rejects non-email chatter and partial email phrases', () => {
    expect(parseAuthStepCtaIntent('my email is user@example.com')).toBeNull();
    expect(parseAuthStepCtaIntent('not-an-email')).toBeNull();
    expect(parseAuthStepCtaIntent('ok')).toBeNull();
    expect(parseAuthStepCtaIntent('')).toBeNull();
  });

  it('admits continue-with / sign-in-with google|apple mirrors', () => {
    for (const text of [
      'continue with google',
      'Continue with Google!',
      'continue with apple',
      'sign in with google',
      'sign up with apple',
      'sign me up with google',
      'login with apple',
      'log in with google',
      'with google',
      'with apple please',
      'I want to continue with google',
    ]) {
      const intent = parseAuthStepCtaIntent(text);
      expect(intent?.kind).toBe('oauth');
      if (intent?.kind === 'oauth') {
        expect(['google', 'apple']).toContain(intent.provider);
      }
    }
    expect(parseAuthStepCtaIntent('continue with google')).toEqual({
      kind: 'oauth',
      provider: 'google',
    });
    expect(parseAuthStepCtaIntent('continue with apple')).toEqual({
      kind: 'oauth',
      provider: 'apple',
    });
  });

  it('rejects bare provider names and unrelated google/apple chat', () => {
    expect(parseAuthStepCtaIntent('google')).toBeNull();
    expect(parseAuthStepCtaIntent('apple')).toBeNull();
    expect(parseAuthStepCtaIntent('I use google analytics')).toBeNull();
    expect(parseAuthStepCtaIntent('keep this handle')).toBeNull();
    expect(parseAuthStepCtaIntent('what about apple music?')).toBeNull();
  });
});

describe('isOnboardingAuthStepVisible', () => {
  it('detects the onboarding auth anchor', () => {
    const emptyRoot = {
      querySelector: () => null,
    } as unknown as ParentNode;
    expect(isOnboardingAuthStepVisible(emptyRoot)).toBe(false);
    expect(isOnboardingAuthStepVisible(null)).toBe(false);

    const withAnchor = {
      querySelector: (selector: string) =>
        selector === '[data-onboarding-auth-anchor]' ? {} : null,
    } as unknown as ParentNode;
    expect(isOnboardingAuthStepVisible(withAnchor)).toBe(true);
  });
});

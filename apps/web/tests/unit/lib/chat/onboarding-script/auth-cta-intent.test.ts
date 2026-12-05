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

  it('admits send-sign-in-code mirrors (ONB-76)', () => {
    for (const text of [
      'send sign-in code',
      'Send sign-in code',
      'send the sign-in code',
      'send a sign in code',
      'send code',
      'please send the code',
    ]) {
      expect(parseAuthStepCtaIntent(text)).toEqual({ kind: 'send-code' });
    }
  });

  it('maps save-spot / reserve free-text to send-code for honesty (ONB-76)', () => {
    for (const text of [
      'save my spot',
      'save your spot',
      'save spot',
      'reserve this',
      'reserve my spot',
      'Reserve this!',
    ]) {
      expect(parseAuthStepCtaIntent(text)).toEqual({ kind: 'send-code' });
    }
  });

  it('maps Reserve @handle / reserve-this-name to send-code (ONB-82)', () => {
    for (const text of [
      'reserve @daftpunk',
      'Reserve @DaftPunk',
      'reserve this name',
      'reserve my name',
      'reserve the handle',
      'reserve this handle please',
      'please reserve @jovie',
    ]) {
      expect(parseAuthStepCtaIntent(text)).toEqual({ kind: 'send-code' });
    }
  });

  it('maps hold-my-name / hold-handle cousins to send-code (ONB-84)', () => {
    for (const text of [
      'hold my name',
      'Hold my name!',
      'hold this handle',
      'hold my handle',
      'hold this name',
      'hold the handle please',
      'please hold my name',
      'hold my spot',
      'hold @daftpunk',
    ]) {
      expect(parseAuthStepCtaIntent(text)).toEqual({ kind: 'send-code' });
    }
  });

  it('maps waitlist/receipt status invent cousins to send-code (ONB-86)', () => {
    for (const text of [
      'is my name reserved',
      'Is my name reserved?',
      'is my handle reserved',
      'is the spot reserved',
      'am I on the waitlist',
      'am I on the wait list?',
      'am I on the wait-list',
      'where is my receipt',
      "where's my receipt",
      'where is the receipt please',
      'lock this name',
      'lock my name',
      'lock this handle',
      'please lock the spot',
      'Lock this name!',
    ]) {
      expect(parseAuthStepCtaIntent(text)).toEqual({ kind: 'send-code' });
    }
  });

  it('maps spot/reservation confirm invent cousins to send-code (ONB-88)', () => {
    for (const text of [
      'do I have a spot',
      'Do I have a spot?',
      'do I have my spot',
      'do I have the spot',
      'confirm my reservation',
      'confirm the reservation',
      'confirm my spot',
      'confirm reservation',
      'please confirm my reservation',
      'Confirm my reservation!',
      'when do I get access',
      'when will I get access?',
      'when do I get access please',
    ]) {
      expect(parseAuthStepCtaIntent(text)).toEqual({ kind: 'send-code' });
    }
  });

  it('maps am-I-confirmed invent cousins to send-code (ONB-90)', () => {
    for (const text of [
      'am I confirmed',
      'Am I confirmed?',
      'am I confirmed yet',
      'am I all confirmed',
      'is this confirmed',
      'is my name confirmed',
      'is my handle confirmed',
      'is the profile confirmed',
      'is my spot confirmed',
      'is my reservation confirmed',
      'did my reservation go through',
      'did the confirmation go through?',
      'did my signup go through',
      'did my sign-up go through',
      'is this locked in',
      'Is this locked in?',
      'is this locked in please',
    ]) {
      expect(parseAuthStepCtaIntent(text)).toEqual({ kind: 'send-code' });
    }
  });

  it.each([
    'can I publish now',
    'Can I publish my profile yet?',
    'can I publish this page now?',
    'when can I publish?',
    'can I go live now?',
    'when can I go live?',
    'when will this go live',
    'when does my page go live?',
    'is my spot ready',
    'is my reservation ready yet?',
  ])('routes publish or readiness question "%s" to send-code', text => {
    expect(parseAuthStepCtaIntent(text)).toEqual({ kind: 'send-code' });
  });

  it.each([
    'can I publish my album now?',
    'when will this go live on Instagram?',
    'when will my livestream go live?',
  ])('leaves unrelated publish question "%s" in chat', text => {
    expect(parseAuthStepCtaIntent(text)).toBeNull();
  });

  it('admits bare sign-in / trouble mirrors without stealing OAuth (ONB-76)', () => {
    expect(parseAuthStepCtaIntent('sign in')).toEqual({ kind: 'sign-in' });
    expect(parseAuthStepCtaIntent('sign me in')).toEqual({ kind: 'sign-in' });
    expect(parseAuthStepCtaIntent('log in')).toEqual({ kind: 'sign-in' });
    expect(parseAuthStepCtaIntent('login')).toEqual({ kind: 'sign-in' });
    expect(parseAuthStepCtaIntent('I want to sign in')).toEqual({
      kind: 'sign-in',
    });
    expect(parseAuthStepCtaIntent('trouble signing in')).toEqual({
      kind: 'trouble',
    });
    expect(parseAuthStepCtaIntent('Trouble signing in?')).toEqual({
      kind: 'trouble',
    });
    expect(parseAuthStepCtaIntent('having trouble signing in')).toEqual({
      kind: 'trouble',
    });
    // OAuth still wins when a provider is named.
    expect(parseAuthStepCtaIntent('sign in with google')).toEqual({
      kind: 'oauth',
      provider: 'google',
    });
  });

  it('maps already-have-an-account free-text to sign-in (ONB-82)', () => {
    for (const text of [
      'I already have an account',
      'already have an account',
      'I have an account',
      'have an account',
      'I already have an account?',
      'already have a account please',
    ]) {
      expect(parseAuthStepCtaIntent(text)).toEqual({ kind: 'sign-in' });
    }
  });

  it('rejects unrelated auth-adjacent chatter', () => {
    expect(parseAuthStepCtaIntent('what genres work best?')).toBeNull();
    expect(parseAuthStepCtaIntent('send me inspiration')).toBeNull();
    expect(parseAuthStepCtaIntent('sign up for my newsletter')).toBeNull();
    expect(parseAuthStepCtaIntent('reserve studio time')).toBeNull();
    expect(parseAuthStepCtaIntent('hold studio time')).toBeNull();
    expect(parseAuthStepCtaIntent('please hold')).toBeNull();
    expect(parseAuthStepCtaIntent('lock studio time')).toBeNull();
    expect(parseAuthStepCtaIntent('is my studio reserved')).toBeNull();
    expect(parseAuthStepCtaIntent('what is a waitlist')).toBeNull();
    expect(parseAuthStepCtaIntent('where is my package')).toBeNull();
    expect(parseAuthStepCtaIntent('confirm studio booking')).toBeNull();
    expect(parseAuthStepCtaIntent('do I have a studio')).toBeNull();
    expect(parseAuthStepCtaIntent('when do I get paid')).toBeNull();
    expect(
      parseAuthStepCtaIntent('am I confirmed for the festival')
    ).toBeNull();
    expect(parseAuthStepCtaIntent('is the booking confirmed')).toBeNull();
    expect(parseAuthStepCtaIntent('did my package go through')).toBeNull();
    expect(parseAuthStepCtaIntent('is this locked up')).toBeNull();
    expect(parseAuthStepCtaIntent('claim this profile')).toBeNull();
    expect(parseAuthStepCtaIntent('create an account')).toBeNull();
    expect(parseAuthStepCtaIntent('open an account for me')).toBeNull();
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

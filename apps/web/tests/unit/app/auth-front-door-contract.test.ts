import { describe, expect, it } from 'vitest';
import { authCopy } from '@/components/providers/auth-copy';
import { APP_ROUTES } from '@/constants/routes';
import {
  getHomepageFrontDoorCtaContract,
  PUBLIC_WAITLIST_URL,
} from '@/data/homepageFrontDoorCta';
import { HOMEPAGE_FRONT_DOOR_CTA } from '@/data/homepageLaunchCopy';
import {
  buildClaimProfileStartHref,
  MARKETING_CTA_INTENTS,
} from '@/data/marketingCtaIntents';
import { MARKETING_PRICING_PLANS } from '@/data/marketingPricingPlans';
import { TIM_WHITE_PROFILE } from '@/lib/tim-white';

describe('auth front-door contract', () => {
  it('keeps the one front-door CTA in open-signup mode, off /signup and /waitlist', () => {
    const contract = getHomepageFrontDoorCtaContract();

    expect(PUBLIC_WAITLIST_URL).toBe(APP_ROUTES.SIGNUP);
    expect(contract.primary.href).not.toBe(APP_ROUTES.WAITLIST);
    expect(contract.primary.label).not.toMatch(/request access/i);
    expect(contract.fallbackSupport).not.toMatch(/limited|reserve/i);

    expect(contract.primary).toEqual({
      label: 'Claim your free profile',
      href: APP_ROUTES.START,
    });
    expect(contract.secondary).toEqual({
      label: 'See a live profile',
      href: TIM_WHITE_PROFILE.publicProfilePath,
    });
    expect(contract.fallbackSupport).toBe('Free forever. No credit card.');
  });

  it('keeps the front door and claims on the qualify chat, free plans on /start, and Pro on /start with monthly intent', () => {
    expect(HOMEPAGE_FRONT_DOOR_CTA.primary.href).toBe(APP_ROUTES.START);
    // Claims enter the /start qualify chat with the canonical claim starter prompt (Tim 2026-09-28, JOV-3379).
    expect(
      new URL(MARKETING_CTA_INTENTS.claimProfile.href, 'https://jov.ie')
        .pathname
    ).toBe(APP_ROUTES.START);
    expect(MARKETING_CTA_INTENTS.claimProfile.href).toBe(
      buildClaimProfileStartHref()
    );
    expect(
      MARKETING_PRICING_PLANS.find(plan => plan.id === 'free')?.ctaHref
    ).toBe(buildClaimProfileStartHref() + '&plan=free');
    expect(
      MARKETING_PRICING_PLANS.find(plan => plan.id === 'pro')?.ctaHref
    ).toBe(`${APP_ROUTES.START}?plan=pro&interval=month`);
    expect(HOMEPAGE_FRONT_DOOR_CTA.primary.href).not.toContain('/waitlist');
    expect(MARKETING_CTA_INTENTS.claimProfile.href).not.toContain('/waitlist');
  });

  it('keeps auth route constants canonical', () => {
    expect(APP_ROUTES.SIGNUP).toBe('/signup');
    expect(APP_ROUTES.SIGNIN).toBe('/signin');
  });

  it('redirects legacy hyphenated auth paths to the canonical auth routes', async () => {
    const nextConfigModule = await import('../../../next.config.js');
    const nextConfig = nextConfigModule.default ?? nextConfigModule;
    const redirects = await nextConfig.redirects();

    expect(
      redirects.find(
        (redirect: { source: string }) => redirect.source === '/sign-up'
      )
    ).toMatchObject({
      source: '/sign-up',
      destination: APP_ROUTES.SIGNUP,
      permanent: true,
    });
    expect(
      redirects.find(
        (redirect: { source: string }) => redirect.source === '/sign-in'
      )
    ).toMatchObject({
      source: '/sign-in',
      destination: APP_ROUTES.SIGNIN,
      permanent: true,
    });
    // Cold `import('next.config.js')` pulls the whole Next config module
    // graph: <1s warm, but the default 12s budget fired under full-suite
    // shard CPU contention.
  }, 45_000);

  it('keeps first-party auth copy aligned with the canonical cross-links', () => {
    expect(authCopy.signUp.start.title).toBe('Continue to Jovie');
    expect(authCopy.signUp.start.actionText).toBe('Have an account?');
    expect(authCopy.signUp.start.actionLink).toBe('Sign in');

    expect(authCopy.signIn.start.title).toBe('Log in to Jovie');
    expect(authCopy.signIn.start.actionText).toBe('Trouble signing in?');
    expect(authCopy.signIn.start.actionLink).toBe('Get help');
  });
});

import { describe, expect, it } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { getHomepageFrontDoorCtaContract } from '@/data/homepageFrontDoorCta';
import { HOMEPAGE_LAUNCH_COPY } from '@/data/homepageLaunchCopy';
import { HOME_MARKETING_HEADER_CTA } from '@/data/marketing/headerCta';
import { MARKETING_PAGE_CONTRACTS } from '@/data/marketing/pageContracts';
import {
  buildClaimProfileStartHref,
  buildVerifiedProfileClaimHref,
  getClaimProfileIntent,
  MARKETING_CTA_INTENTS,
} from '@/data/marketingCtaIntents';
import { PRODUCT_CLAIM_HREF } from '@/data/productCopy';
import { getPublicPriceClaim } from '@/lib/billing/offer-truth';
import { viaJovieHref } from '@/lib/growth/loop-links';
import { TIM_WHITE_PROFILE } from '@/lib/tim-white';

describe('marketing CTA intent registry', () => {
  it('opens the canonical live artist from both public proof intents', () => {
    const homepage = getHomepageFrontDoorCtaContract();
    expect(MARKETING_CTA_INTENTS.seeLiveProfile.href).toBe(
      TIM_WHITE_PROFILE.publicProfilePath
    );
    expect(homepage.secondary?.href).toBe(TIM_WHITE_PROFILE.publicProfilePath);
    expect(homepage.secondary?.href).not.toBe(APP_ROUTES.ARTIST_PROFILES);
    expect(HOMEPAGE_LAUNCH_COPY.hero.secondaryCta.href).toBe(
      TIM_WHITE_PROFILE.publicProfilePath
    );
  });

  it('preserves empty handles at the open auth entry with an automatic starter prompt', () => {
    expect(buildClaimProfileStartHref(undefined)).toBe(
      '/start?starter_prompt=I+want+to+claim+my+profile.'
    );
    expect(buildClaimProfileStartHref(' @ ')).toBe(
      '/start?starter_prompt=I+want+to+claim+my+profile.'
    );
  });

  it('keeps the open-door claim truthful and routed to the qualify chat', () => {
    const intent = getClaimProfileIntent();

    expect(intent).toBe(MARKETING_CTA_INTENTS.claimProfile);
    expect(intent.eventName).toBe('landing_cta_claim_profile');
    expect(intent.support.toLowerCase()).not.toContain('limited access');
    expect(intent.support.toLowerCase()).not.toContain('reserve');
    expect(intent.label).toBe('Claim your profile');
    expect(intent.href).toBe(
      '/start?starter_prompt=I+want+to+claim+my+profile.'
    );
    expect(intent.support).toBe('Free to start. No credit card.');
    expect(buildClaimProfileStartHref('@river-signal')).toBe(
      '/start?starter_prompt=I+want+to+claim+jov.ie%2Friver-signal.&handle=river-signal'
    );
  });

  it('builds handle-aware claim destinations without inventing a second CTA dialect', () => {
    expect(buildClaimProfileStartHref()).toBe(
      MARKETING_CTA_INTENTS.claimProfile.href
    );
    const withHandle = new URL(
      buildClaimProfileStartHref('@river-signal'),
      'https://jov.ie'
    );
    expect(withHandle.origin).toBe('https://jov.ie');
    expect(withHandle.pathname).toBe(APP_ROUTES.START);
    expect(withHandle.searchParams.get('handle')).toBe('river-signal');
    expect(withHandle.searchParams.get('starter_prompt')).toContain(
      'jov.ie/river-signal'
    );
  });

  it('routes each open-claim intent to /start (JOV-12404)', () => {
    const openClaimHrefs = [
      { surface: 'cta-intent', href: getClaimProfileIntent().href },
      { surface: 'marketing-header', href: HOME_MARKETING_HEADER_CTA.href },
      { surface: 'pricing-free', href: getPublicPriceClaim('free').ctaHref },
      { surface: 'product-claim', href: PRODUCT_CLAIM_HREF },
      {
        surface: 'artist-profiles-contract',
        href: MARKETING_PAGE_CONTRACTS['(marketing)/artist-profiles/page.tsx']
          .primaryCta.href,
      },
      {
        surface: 'product-contract',
        href: MARKETING_PAGE_CONTRACTS['(marketing)/product/page.tsx']
          .primaryCta.href,
      },
    ];

    for (const { surface, href } of openClaimHrefs) {
      expect(new URL(href, 'https://jov.ie').pathname, surface).toBe(
        APP_ROUTES.START
      );
    }
  });

  it('routes verified ownership claims to /{handle}/claim (JOV-12404)', () => {
    expect(buildVerifiedProfileClaimHref('river-signal')).toBe(
      '/river-signal/claim?next=auth'
    );
    expect(buildVerifiedProfileClaimHref('@river-signal')).toBe(
      '/river-signal/claim?next=auth'
    );
  });

  it('routes Powered by Jovie through /start with loop attribution (JOV-12404)', () => {
    const href = viaJovieHref('footer', getClaimProfileIntent().href);
    const url = new URL(href, 'https://jov.ie');
    expect(url.pathname).toBe(APP_ROUTES.START);
    expect(url.searchParams.get('utm_source')).toBe('via_jovie');
    expect(url.searchParams.get('utm_campaign')).toBe('via-jovie-footer');
  });
});

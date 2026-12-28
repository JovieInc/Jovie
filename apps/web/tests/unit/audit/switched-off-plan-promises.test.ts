import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ARTIST_VISIBILITY_ACTIVATION_COPY } from '@/app/billing/success/checkout-success-state';
import { GET as getLlmsTxt } from '@/app/llms.txt/route';
import { GET as getLlmsFullTxt } from '@/app/llms-full.txt/route';
import { linkfireComparison } from '@/content/comparisons/linkfire';
import { linktreeComparison } from '@/content/comparisons/linktree';
import { pricingStory } from '@/data/marketing/pricingPageCopy';
import { VERIFIED_PROFILE_CLAIM_SUPPORT } from '@/data/marketingCtaIntents';
import { MARKETING_PRICING_PLANS } from '@/data/marketingPricingPlans';
import { PRE_SAVE_COPY } from '@/data/preSaveCopy';
import { GOLDEN_PATH_CLAIMS } from '@/data/product-truth/golden-path-claims';
import { allClaims } from '@/lib/billing/offer/claims';
import { headlines, UPGRADE_OFFER_LINES } from '@/lib/billing/offer/paywall';
import { PUBLIC_PRICING_COMPARISON } from '@/lib/billing/public-pricing-features';
import {
  isSwitchedOff,
  SWITCHED_ENTITLEMENTS,
} from '@/lib/entitlements/delivery';
import {
  type BooleanEntitlement,
  ENTITLEMENT_REGISTRY,
  PRICING_COMPARISON,
} from '@/lib/entitlements/registry';
import { detectPlatform } from '@/lib/utils/platform-detection';

/**
 * A plan may not sell a feature that is switched off. The $12 plan listed
 * release emails for two months while every send was denied in code: the
 * entitlement was on, so each surface that read it looked right.
 */

/** How a promise of each switched feature reads, on any plan surface. */
const PROMISE_TERMS: Partial<Record<BooleanEntitlement, RegExp>> = {
  canSendNotifications:
    /\brelease(?:[- ]day)? (?:emails?|notifications?|alerts?)\b|\bemails? your (?:\w+ )?(?:fans|subscribers)\b|\bup to \d+ fan emails\b|\bnotif(?:y|ies) (?:your |every |all )?(?:fans|subscribers)\b/iu,
};

const webRoot = process.cwd();
const source = (path: string) => readFileSync(resolve(webRoot, path), 'utf8');

function docsPages(): [string, string][] {
  const directory = resolve(webRoot, '../docs/app');
  return readdirSync(directory, { encoding: 'utf8', recursive: true })
    .filter(path => path.endsWith('.mdx'))
    .map(path => [
      `docs/${path}`,
      readFileSync(resolve(directory, path), 'utf8'),
    ]);
}

/** Everywhere a visitor or buyer reads what a plan or a claim gets them. */
const planSurfaces: [string, string][] = [
  ['public pricing table', JSON.stringify(PUBLIC_PRICING_COMPARISON)],
  ['public pricing cards', JSON.stringify(MARKETING_PRICING_PLANS)],
  [
    'in-app plan lists',
    JSON.stringify(
      Object.values(ENTITLEMENT_REGISTRY).map(plan => plan.marketing)
    ),
  ],
  ['offer claims', JSON.stringify(allClaims())],
  ['checkout success', JSON.stringify(ARTIST_VISIBILITY_ACTIVATION_COPY)],
  ['upgrade offer lines', JSON.stringify(UPGRADE_OFFER_LINES)],
  ['golden path claims', JSON.stringify(GOLDEN_PATH_CLAIMS)],
  ['release page claim line', VERIFIED_PROFILE_CLAIM_SUPPORT],
  ...[
    'app/onboarding/checkout/OnboardingCheckoutClient.tsx',
    'components/organisms/billing/CurrentPlanCard.tsx',
    'components/features/profile/ClaimBanner.tsx',
  ].map((path): [string, string] => [path, source(path)]),
  ...docsPages(),
];

it('keeps the unavailable 180-day range out of plan copy', () => {
  const surfaces = [
    ...planSurfaces,
    ['plan comparison', JSON.stringify(PRICING_COMPARISON)],
  ];
  for (const [name, copy] of surfaces) {
    expect(copy, name).not.toMatch(/\b180[- ]days?\b/iu);
  }
});

/** Tim, Dec 26 2026: downloads stay free on every plan. Only sending is paid. */
it('never sells the email download, which every plan has', () => {
  const download =
    /\b(?:download|export)(?:s|ing)?\b[^.'"]{0,40}\b(?:emails?|list|subscribers?|contacts?|fans)\b|\b(?:contact|subscriber|email) exports?\b|\blist, to keep\b/iu;
  expect(
    Object.values(ENTITLEMENT_REGISTRY).map(
      plan => plan.booleans.canExportContacts
    )
  ).not.toContain(false);
  const paid = [
    ['upgrade offer', JSON.stringify([UPGRADE_OFFER_LINES, headlines])],
    ['offer claims', JSON.stringify(allClaims())],
    ...(['pro', 'max'] as const).map(plan => [
      plan,
      JSON.stringify(ENTITLEMENT_REGISTRY[plan].marketing),
    ]),
    ...[
      'components/homepage/HomepageSpecSections.tsx',
      'lib/email/lifecycle/templates.ts',
      'lib/email/templates/payment-recovered.ts',
      'lib/email/templates/subscription-receipt.ts',
    ].map(path => [path, source(path)]),
  ];
  for (const [name, copy] of paid) expect(copy, name).not.toMatch(download);
});

/**
 * An unreleased song on a free page renders ScheduledReleasePage, which has the
 * countdown and the sign-up. The plan card sold that as a paid extra anyway.
 */
it('never sells the countdown page, which every plan has', () => {
  const freePage = source(
    'components/features/release/ScheduledReleasePage.tsx'
  );
  expect(freePage).toContain('<ReleaseCountdown');
  expect(freePage).toContain('<ProfileInlineNotificationsCTA');
  const paid = [
    [
      'pricing card',
      JSON.stringify(pricingStory('Pro', '$1', 14, 'a month').benefits),
    ],
    [
      'homepage plan',
      source('components/homepage/HomepageSpecSections.tsx').match(
        /const benefits = \[[\s\S]*?\] as const;/u
      )?.[0] ?? '',
    ],
  ];
  for (const [name, copy] of paid) {
    expect(copy, name).toMatch(/verified badge/iu);
    expect(copy, name).not.toMatch(/\bcountdowns?\b/iu);
  }
});

describe('plans never sell a switched-off feature', () => {
  it.each(SWITCHED_ENTITLEMENTS)('knows how a promise of %s reads', key => {
    expect(PROMISE_TERMS[key]).toBeInstanceOf(RegExp);
  });

  it.each(planSurfaces)('%s promises nothing that is off', (_name, copy) => {
    for (const key of SWITCHED_ENTITLEMENTS.filter(isSwitchedOff)) {
      expect(copy).not.toMatch(PROMISE_TERMS[key] ?? /^/);
    }
  });

  it('ties every registry row that sells a switched feature to its switch', () => {
    const rows = PRICING_COMPARISON.flatMap(category => category.features);
    for (const key of SWITCHED_ENTITLEMENTS) {
      const selling = rows.filter(row => PROMISE_TERMS[key]?.test(row.name));
      expect(selling.length).toBeGreaterThan(0);
      for (const row of selling) expect(row.entitlement).toBe(key);
    }
  });

  it('puts the row back once the switch opens', async () => {
    vi.resetModules();
    vi.doMock('@/lib/outbound/audience-effect-policy', () => ({
      denyAudienceEffect: () => ({ dispatchAllowed: true }),
    }));
    const { getPaidPlanAdditionNames } = await import(
      '@/lib/billing/public-pricing-features'
    );
    expect(getPaidPlanAdditionNames()).toContain(
      'Release emails to subscribers who opted in'
    );
    vi.doUnmock('@/lib/outbound/audience-effect-policy');
  });
});

/**
 * Jovie runs no native Spotify or Apple Music pre-save, by decision. The page,
 * the plan lists and the comparison sold one for months because a callback and
 * a daily job exist, though no button ever reached them.
 */
describe('nothing sells a native pre-save', () => {
  const NATIVE_PRE_SAVE_PROMISE =
    /\b(?:pre-?save campaigns?|pre-?saves are|listeners save your release|fans? (?:can )?pre-?save|saves the release|refresh token|pre-?save access)\b/iu;

  it.each([
    ...planSurfaces,
    ['plan comparison', JSON.stringify(PRICING_COMPARISON)],
    ['pre-save page', JSON.stringify(PRE_SAVE_COPY)],
    ['Linkfire comparison', JSON.stringify(linkfireComparison)],
  ] as [string, string][])('%s', (_name, copy) => {
    expect(copy).not.toMatch(NATIVE_PRE_SAVE_PROMISE);
  });

  it.each([
    ['llms.txt', getLlmsTxt],
    ['llms-full.txt', getLlmsFullTxt],
  ])('%s says so', async (_name, get) => {
    const text = await get().text();
    expect(text).not.toMatch(NATIVE_PRE_SAVE_PROMISE);
    expect(text).toContain('does not run native Spotify or Apple Music');
  });

  it('the comparison does not tick the row', () => {
    const row = linkfireComparison.features.find(
      feature => feature.name === 'Pre-save links'
    );
    expect(row?.jovie).toBe(false);
  });
});

/**
 * The same class on the pages where people sign up: they named the moment,
 * presales and merch while every send was denied in code.
 */
describe('sign-up pages promise no message while sends are off', () => {
  const DELIVERY_PROMISE =
    /\bthe moment (?:it|they) (?:launch(?:es)?|drops?)\b|\bpresale\b|\bwe'll (?:text|email) you when\b/iu;

  it.each([
    'app/[username]/[slug]/page.tsx',
    'app/[username]/alerts/page.tsx',
    'app/a/[handle]/[slug]/page.tsx',
    'components/features/alerts/AlertGrowthLanding.tsx',
    'components/features/alerts/UnpublishedEntityAlerts.tsx',
  ])('%s', path => {
    if (isSwitchedOff('canSendNotifications')) {
      expect(source(path)).not.toMatch(DELIVERY_PROMISE);
    }
  });
});

/**
 * Both comparison pages ticked fan notifications while every send was denied,
 * and the Linktree page said to add any public link when a profile takes only
 * social and music ones. Opening the switch fails this until the rows go back.
 */
describe('comparison pages credit Jovie only with what it does today', () => {
  it.each([
    [linkfireComparison, 'Audience notifications'],
    [linktreeComparison, 'Subscriber update notifications'],
  ])('$slug ticks notifications only once sends are on', (page, name) => {
    const row = page.features.find(feature => feature.name === name);
    expect(row?.jovie).toBe(!isSwitchedOff('canSendNotifications'));
  });

  it('the Linktree page never says to add any link', () => {
    const copy = JSON.stringify(linktreeComparison);
    expect(copy).not.toMatch(/\badd your public links\b/iu);
    expect(detectPlatform('https://noravale.com').isValid).toBe(false);
  });
});

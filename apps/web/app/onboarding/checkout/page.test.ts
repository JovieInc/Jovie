import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  interval: undefined as string | undefined,
  profile: vi.fn(),
  hasOfferState: vi.fn(),
  recordOfferEvent: vi.fn(),
  recordCheckoutShown: vi.fn(),
  alreadyOnPlan: vi.fn(),
}));
vi.mock('next/headers', () => ({
  cookies: async () => ({
    getAll: () => [],
    get: () => (mocks.interval ? { value: mocks.interval } : undefined),
  }),
}));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error('redirect:' + url);
  },
}));
vi.mock('@/app/app/(shell)/dashboard/actions', () => ({
  getDashboardData: mocks.profile,
}));
vi.mock('@/lib/auth/gate', () => ({
  CanonicalUserState: { UNAUTHENTICATED: 'logged_out' },
  resolveUserState: async () => ({
    clerkUserId: 'user',
    dbUserId: 'app-user',
    state: 'active',
  }),
  getRedirectForState: (state: string) =>
    state === 'active' ? '/app' : '/start',
}));
vi.mock('@/lib/auth/plan-intent', () => ({
  DEFAULT_UPSELL_PLAN: 'pro',
  getPlanIntentFromCookies: () => null,
  isPaidIntent: (plan: string) => plan === 'pro' || plan === 'max',
  recommendPlan: () => 'pro',
  validatePlan: (plan: string) => plan,
}));
vi.mock('@/lib/config/pricing', () => ({
  PRICING: { pro: { monthly: { priceId: 'price_visibility', amount: 19900 } } },
}));
vi.mock('@/lib/onboarding/upgrade-offer', () => ({
  hasOnboardingUpgradeOfferState: mocks.hasOfferState,
  recordOnboardingUpgradeOfferEvent: mocks.recordOfferEvent,
  recordOnboardingCheckoutShown: mocks.recordCheckoutShown,
  getUpgradePlanState: async () => ({
    alreadyOnPlan: await mocks.alreadyOnPlan(),
    trialDaysRemaining: null,
  }),
}));
vi.mock('./OnboardingCheckoutClient', () => ({
  OnboardingCheckoutClient: () => null,
}));

import * as checkoutClaim from '@/lib/claim/checkout-claim-state.server';
import Page from './page';

function stubCheckoutClaimState(
  state: checkoutClaim.CheckoutClaimState = 'clear'
) {
  vi.spyOn(checkoutClaim, 'readCheckoutClaimState').mockResolvedValue(state);
}

beforeEach(() => {
  stubCheckoutClaimState();
  mocks.interval = undefined;
  mocks.profile.mockReset().mockResolvedValue({ selectedProfile: null });
  mocks.hasOfferState.mockReset().mockResolvedValue(false);
  mocks.recordOfferEvent.mockReset().mockResolvedValue({ ok: true });
  mocks.recordCheckoutShown.mockReset().mockResolvedValue({ ok: true });
  mocks.alreadyOnPlan.mockReset().mockResolvedValue(false);
  delete process.env.PUBLIC_NOAUTH_SMOKE;
  delete process.env.E2E_VISUAL_CAPTURE_SYNTHETIC_AUTH;
  delete process.env.NEXT_PUBLIC_E2E_MODE;
  delete process.env.VERCEL_ENV;
  delete process.env.CI;
});

it('renders the screen-cert fixture only outside production (JOV-8068)', async () => {
  process.env.PUBLIC_NOAUTH_SMOKE = '1';
  process.env.E2E_VISUAL_CAPTURE_SYNTHETIC_AUTH = '1';
  process.env.CI = 'true';
  const page = await Page({ searchParams: Promise.resolve({}) });
  expect(page.props).toMatchObject({
    plan: 'pro',
    isDefaultUpsell: true,
    preview: { artist: { displayName: 'Ivo Lindqvist' } },
  });
  expect(mocks.profile).not.toHaveBeenCalled();
  expect(mocks.recordOfferEvent).not.toHaveBeenCalled();
});

it('keeps the checkout fixture closed on a production deployment (JOV-8068)', async () => {
  process.env.PUBLIC_NOAUTH_SMOKE = '1';
  process.env.E2E_VISUAL_CAPTURE_SYNTHETIC_AUTH = '1';
  process.env.CI = 'true';
  process.env.VERCEL_ENV = 'production';
  await expect(
    Page({ searchParams: Promise.resolve({ plan: 'pro' }) })
  ).rejects.toThrow('redirect:/app');
  expect(mocks.recordOfferEvent).not.toHaveBeenCalled();
});
it.each(['year', 'annual', 'weekly'])(
  'rejects explicit unsupported interval %s before checkout',
  async interval => {
    await expect(
      Page({ searchParams: Promise.resolve({ plan: 'pro', interval }) })
    ).rejects.toThrow('redirect:/pricing');
    expect(mocks.profile).not.toHaveBeenCalled();
  }
);
it('rejects stale annual cookie after onboarding', async () => {
  mocks.interval = 'year';
  await expect(
    Page({ searchParams: Promise.resolve({ plan: 'pro' }) })
  ).rejects.toThrow('redirect:/pricing');
});
it('rejects retired Max instead of silently purchasing Pro', async () => {
  await expect(
    Page({ searchParams: Promise.resolve({ plan: 'max' }) })
  ).rejects.toThrow('redirect:/pricing');
});
const PROFILE_ID = '11111111-1111-4111-8111-111111111111';
const PROFILE = {
  id: PROFILE_ID,
  displayName: 'Test Artist',
  username: 'testartist',
  avatarUrl: null,
  spotifyFollowers: null,
  isPublic: true,
  isClaimed: true,
  onboardingCompletedAt: new Date('2026-10-01'),
};

it('passes only the current monthly price to checkout', async () => {
  mocks.profile.mockResolvedValue({ selectedProfile: PROFILE });
  const page = await Page({
    searchParams: Promise.resolve({ plan: 'pro', interval: 'month' }),
  });
  expect(page.props).toMatchObject({
    monthlyPriceId: 'price_visibility',
    monthlyAmount: 19900,
    annualPriceId: null,
    annualAmount: null,
  });
});

it.each([null, { selectedProfile: { ...PROFILE, isClaimed: false } }])(
  'never renders the organic upsell without a live claimed profile (JOV-8068): %j',
  async selected => {
    mocks.profile.mockResolvedValue(selected ?? { selectedProfile: null });
    // Canonical-state routing resumes mid-onboarding users at /start and
    // already-active users at /app — either way the offer is not shown.
    await expect(
      Page({ searchParams: Promise.resolve({ plan: 'pro' }) })
    ).rejects.toThrow('redirect:/app');
    expect(mocks.recordOfferEvent).not.toHaveBeenCalled();
  }
);

it('still serves explicit paid intent without a live profile', async () => {
  const page = await Page({
    searchParams: Promise.resolve({ plan: 'pro', source: 'intent' }),
  });
  expect(page.props).toMatchObject({ plan: 'pro', profileId: null });
});

it('records offer seen and renders for a first-time claimed artist', async () => {
  mocks.profile.mockResolvedValue({ selectedProfile: PROFILE });
  await Page({ searchParams: Promise.resolve({ plan: 'pro' }) });
  expect(mocks.recordOfferEvent).toHaveBeenCalledWith(
    PROFILE_ID,
    'seen',
    'pro'
  );
  expect(mocks.recordCheckoutShown).toHaveBeenCalledWith({
    profileId: PROFILE_ID,
    plan: 'pro',
    source: 'upsell_intercept',
  });
});

it('skips the organic upsell after Not Now', async () => {
  mocks.profile.mockResolvedValue({ selectedProfile: PROFILE });
  mocks.hasOfferState.mockResolvedValue(true);
  await expect(
    Page({ searchParams: Promise.resolve({ plan: 'pro' }) })
  ).rejects.toThrow(/^redirect:/);
  expect(mocks.recordOfferEvent).not.toHaveBeenCalled();
});

it('still serves artist-initiated paid intent even after the offer was seen', async () => {
  mocks.profile.mockResolvedValue({ selectedProfile: PROFILE });
  mocks.hasOfferState.mockResolvedValue(true);
  const page = await Page({
    searchParams: Promise.resolve({ plan: 'pro', source: 'intent' }),
  });
  expect(page.props).toMatchObject({
    plan: 'pro',
    profileId: PROFILE_ID,
  });
  // Intent-driven checkout is not an offer impression.
  expect(mocks.recordOfferEvent).not.toHaveBeenCalled();
});

it('says the artist is already on the plan instead of selling it again', async () => {
  mocks.profile.mockResolvedValue({ selectedProfile: PROFILE });
  mocks.alreadyOnPlan.mockResolvedValue(true);
  const page = await Page({
    searchParams: Promise.resolve({ plan: 'pro', source: 'intent' }),
  });
  expect(page.props).toMatchObject({
    alreadyOnPlan: true,
    profileId: PROFILE_ID,
  });
  expect(mocks.recordOfferEvent).not.toHaveBeenCalled();
  expect(mocks.recordCheckoutShown).not.toHaveBeenCalled();
});

it("draws the artist's own page below the offer", async () => {
  mocks.profile.mockResolvedValue({ selectedProfile: PROFILE });
  const page = await Page({ searchParams: Promise.resolve({ plan: 'pro' }) });
  expect(page.props.preview).toMatchObject({
    artist: {
      id: PROFILE_ID,
      username: 'testartist',
      displayName: 'Test Artist',
    },
  });
});

it('shows a waiting artist the claim terms', async () => {
  stubCheckoutClaimState('proof_pending');
  mocks.profile.mockResolvedValue({
    selectedProfile: { ...PROFILE, isPublic: false },
  });
  const page = await Page({
    searchParams: Promise.resolve({ plan: 'pro', source: 'intent' }),
  });
  expect(page.props).toMatchObject({ proofPending: true });
});

it('sends an artist we turned down to support instead of checkout', async () => {
  stubCheckoutClaimState('turned_down');
  mocks.profile.mockResolvedValue({ selectedProfile: PROFILE });
  await expect(
    Page({ searchParams: Promise.resolve({ plan: 'pro', source: 'intent' }) })
  ).rejects.toThrow('redirect:/claim?state=turned_down');
  expect(mocks.recordCheckoutShown).not.toHaveBeenCalled();
});

it('shows the pending terms on the real-auth Golden Path smoke server', async () => {
  vi.stubEnv('E2E_TEST_MODE', '1');
  try {
    vi.stubEnv('PUBLIC_NOAUTH_SMOKE', '1');
    vi.stubEnv('CI', 'true');
    vi.stubEnv('VERCEL_ENV', 'development');
    stubCheckoutClaimState('proof_pending');
    mocks.profile.mockResolvedValue({
      selectedProfile: { ...PROFILE, isPublic: false },
    });
    const page = await Page({
      searchParams: Promise.resolve({ plan: 'pro', source: 'intent' }),
    });
    expect(page.props).toMatchObject({
      proofPending: true,
      profileId: PROFILE.id,
    });
  } finally {
    vi.unstubAllEnvs();
  }
});

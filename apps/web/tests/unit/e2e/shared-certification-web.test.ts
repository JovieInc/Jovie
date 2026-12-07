import type { Browser, BrowserContext, Page } from '@playwright/test';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

const mocks = vi.hoisted(() => ({
  sql: vi.fn(),
  prepareLanding: vi.fn(),
  prepareOnboarding: vi.fn(),
  ready: vi.fn(),
  paid: vi.fn(),
  billing: vi.fn(),
  stripe: vi.fn(),
  teardown: vi.fn(),
}));
vi.mock('@neondatabase/serverless', () => ({ neon: () => mocks.sql }));
vi.mock('@playwright/test', async importOriginal => {
  const actual = await importOriginal<typeof import('@playwright/test')>();
  return { ...actual, expect: actual.expect.configure({ timeout: 500 }) };
});
vi.mock('../../e2e/helpers/golden-path-preview', () => ({
  assertPreviewCertificationReady: mocks.ready,
  preparePreviewLanding: mocks.prepareLanding,
  preparePreviewOnboarding: mocks.prepareOnboarding,
}));
vi.mock('../../e2e/helpers/golden-path-paid-checkout', () => ({
  completeCertifiedPaidJourney: mocks.paid,
}));
vi.mock('../../e2e/helpers/stripe-helpers', () => ({
  getBillingStatus: mocks.billing,
  getRequiredStripeTestContext: mocks.stripe,
}));
vi.mock('../../e2e/helpers/claim-dogfood-fixtures', () => ({
  teardownGoldenPathRun: mocks.teardown,
}));

import { chromium } from '@playwright/test';
import { HOMEPAGE_EDITORIAL_COPY } from '@/data/homepageEditorialCopy';
import { getClaimProfileIntent } from '@/data/marketingCtaIntents';
import { OFFER } from '@/lib/billing/offer/offer';
import { PRO_TRIAL_TRUTH } from '@/lib/billing/offer-truth';
import {
  completePaid,
  prepare,
  verifyArtist,
  verifyClaim,
  verifyHomepage,
  verifyOffer,
  verifyPublicRelease,
} from '../../e2e/helpers/shared-certification-web';

const origin = 'https://cert-fixture.vercel.app';
const email = 'browse-ready+synthetic-prodcert-fixture@jov.ie';
const artist = {
  name: 'Selected Artist',
  spotifyId: 'selected-fixture',
  url: 'https://open.spotify.com/artist/selected-fixture',
};
const release = {
  title: 'Real Imported Release',
  slug: 'real-release',
  spotifyUrl: 'https://open.spotify.com/album/real-fixture',
};
const claim = {
  origin,
  email,
  handle: 'chosen-handle',
  profileId: 'profile-1',
  conversationId: 'conversation-1',
};
const owned = {
  ...claim,
  appUserId: 'user-1',
  betterAuthUserId: 'auth-1',
  claimId: 'claim-1',
  spotifyArtistId: artist.spotifyId,
  release,
};
const owner = {
  ...owned,
  activeProfileId: claim.profileId,
  artistName: artist.name,
  isPublic: true,
  isClaimed: true,
  claimCount: 1,
  conversationProfileId: claim.profileId,
  conversationUserId: owned.appUserId,
};
const config = {
  paidOutcome: {
    price: OFFER.plans.pro.amountCents / 100,
    currency: OFFER.currency.toUpperCase(),
    interval: OFFER.plans.pro.interval,
    trialDays: OFFER.trial.days,
  },
};
const taskTitle = 'Owned paid task';

describe('shared web certification semantic detectors', () => {
  let browser: Browser;
  let context: BrowserContext;
  let page: Page;
  let wrongPublicArtist: boolean;
  let renderedTrial: boolean;

  async function intercept(target: Page | BrowserContext) {
    await target.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/chat') {
        await route.fulfill({
          json: { reply: release.title },
        });
        return;
      }
      let body = `<h1>${HOMEPAGE_EDITORIAL_COPY.hero.headline}</h1><p>${HOMEPAGE_EDITORIAL_COPY.hero.subhead}</p><a data-testid="homepage-primary-cta" href="${getClaimProfileIntent().href}">${getClaimProfileIntent().label}</a>`;
      if (url.pathname === '/pricing')
        body = `<section data-testid="marketing-pricing-plan-pro"><p>${OFFER.plans.pro.displayName}</p><p>$${config.paidOutcome.price}</p></section><section data-testid="marketing-pricing-plan-free"><p>Free</p></section>${renderedTrial ? `<p>${PRO_TRIAL_TRUTH}</p>` : ''}`;
      else if (url.pathname === '/app/chat')
        body = `<div data-testid="chat-composer-surface" data-interactive-ready="true"><input aria-label="Chat message input"><button onclick="fetch('/api/chat',{method:'POST'}).then(r=>r.json()).then(x=>{const e=document.createElement('p');e.dataset.testid='chat-message-reply';e.textContent=x.reply;document.body.append(e)})">Send message</button></div>`;
      else if (url.pathname === '/app/tasks')
        body = `<div data-testid="tasks-workspace">${taskTitle}</div>`;
      else if (url.pathname === `/${claim.handle}`)
        body = `<h1>${wrongPublicArtist ? 'Placeholder' : artist.name}</h1><a href="/${claim.handle}/${release.slug}">${release.title}</a>`;
      else if (url.pathname === `/${claim.handle}/${release.slug}`)
        body = `<h1>${release.title}</h1><a href="${release.spotifyUrl}">Spotify</a>`;
      await route.fulfill({ contentType: 'text/html', body });
    });
  }
  beforeAll(async () => {
    browser = await chromium.launch({ headless: true });
  });
  afterAll(async () => {
    await browser?.close();
  });
  beforeEach(async () => {
    vi.clearAllMocks();
    vi.stubEnv('DATABASE_URL', 'fixture-only');
    mocks.ready.mockReturnValue(origin);
    mocks.billing.mockResolvedValue({ isPro: true, plan: 'pro' });
    mocks.sql.mockImplementation(async (parts: TemplateStringsArray) =>
      parts.join('').includes('FROM users u JOIN') ? [owner] : [release]
    );
    wrongPublicArtist = false;
    renderedTrial = true;
    mocks.prepareLanding.mockImplementation(intercept);
    context = await browser.newContext();
    await intercept(context);
    page = await context.newPage();
  });
  afterEach(async () => {
    await context?.close();
    vi.unstubAllEnvs();
  });

  it('requires the current hero outcome and working claim link', async () => {
    await page.goto(origin);
    await verifyHomepage(page);
    await page.locator('h1').evaluate(node => {
      node.textContent = 'Placeholder';
    });
    await expect(verifyHomepage(page)).rejects.toThrow();
  });
  it('requires the selected artist and exact imported release', async () => {
    await page.setContent(`<p>${artist.name}</p><p>${release.title}</p>`);
    await verifyArtist({ page, owned, artist });
    await page.setContent(`<p>${artist.name}</p><p>A placeholder release</p>`);
    await expect(verifyArtist({ page, owned, artist })).rejects.toThrow();
  });
  it('keeps the app reverse trial distinct from the paid Stripe offer', async () => {
    await verifyOffer({ page, config, owned });
    renderedTrial = false;
    await expect(verifyOffer({ page, config, owned })).rejects.toThrow();
  });
  it('rejects a stale configured amount or trial before navigating', async () => {
    await expect(
      verifyOffer({
        page,
        config: { paidOutcome: { ...config.paidOutcome, price: 199 } },
        owned,
      })
    ).rejects.toThrow();
    await expect(
      verifyOffer({
        page,
        config: { paidOutcome: { ...config.paidOutcome, trialDays: 30 } },
        owned,
      })
    ).rejects.toThrow();
    expect(page.url()).toBe('about:blank');
  });
  it('reads the same canary session and an owned ingested release', async () => {
    const actorPage = {
      request: {
        get: vi.fn(async () => ({
          status: () => 200,
          json: async () => ({ user: { id: owned.betterAuthUserId, email } }),
        })),
      },
    } as unknown as Page;
    expect(await verifyClaim({ page: actorPage, claim, artist })).toEqual(
      owned
    );
    mocks.sql.mockResolvedValueOnce([
      { ...owner, conversationUserId: 'foreign-user' },
    ]);
    await expect(
      verifyClaim({ page: actorPage, claim, artist })
    ).rejects.toThrow('conversationUserId');
  });
  it('rejects a foreign auth account before reading claim state', async () => {
    const actorPage = {
      request: {
        get: async () => ({
          status: () => 200,
          json: async () => ({
            user: { id: 'foreign', email: 'foreign@example.invalid' },
          }),
        }),
      },
    } as unknown as Page;
    await expect(
      verifyClaim({ page: actorPage, claim, artist })
    ).rejects.toThrow();
    expect(mocks.sql).not.toHaveBeenCalled();
  });
  it('opens the exact release anonymously and verifies the requested AI fact', async () => {
    await page.goto(`${origin}/${claim.handle}`);
    await verifyPublicRelease({ page, owned, artist });
    expect(page.url()).toBe(`${origin}/${claim.handle}/${release.slug}`);
    expect(browser.contexts()).toHaveLength(1);
  });
  it('rejects an anonymous soft-200 for the wrong artist', async () => {
    await page.goto(`${origin}/${claim.handle}`);
    wrongPublicArtist = true;
    await expect(
      verifyPublicRelease({ page, owned, artist })
    ).rejects.toThrow();
    expect(browser.contexts()).toHaveLength(1);
  });
  it('captures the same paid task before the canonical helper resets it', async () => {
    const order: string[] = [];
    mocks.paid.mockImplementation(async args => {
      order.push('provider-proof');
      await args.onPaidOutcome({ taskTitle });
      order.push('cleanup');
    });
    await completePaid({
      page,
      owned,
      onPaidOutcome: async () => {
        order.push('capture');
        expect(page.url()).toBe(`${origin}/app/tasks`);
      },
    });
    expect(order).toEqual(['provider-proof', 'capture', 'cleanup']);
    expect(mocks.paid.mock.calls[0][0]).toMatchObject({
      appUserId: owned.appUserId,
      betterAuthUserId: owned.betterAuthUserId,
      profileId: owned.profileId,
      claimId: owned.claimId,
    });
  });
  it('cannot capture a paid task with a free billing readback', async () => {
    mocks.billing.mockResolvedValue({ isPro: false, plan: 'free' });
    mocks.paid.mockImplementation(async args => {
      await args.onPaidOutcome({ taskTitle });
    });
    const capture = vi.fn();
    await expect(
      completePaid({ page, owned, onPaidOutcome: capture })
    ).rejects.toThrow();
    expect(capture).not.toHaveBeenCalled();
  });
  it('refuses returning or non-canary identities before provider traffic', async () => {
    await expect(
      prepare({ page, account: { email: 'person@example.invalid' }, origin })
    ).rejects.toThrow();
    expect(mocks.stripe).not.toHaveBeenCalled();
    mocks.sql.mockResolvedValueOnce([{ id: 'existing-user' }]);
    await expect(prepare({ page, account: { email }, origin })).rejects.toThrow(
      'fresh owned canary'
    );
    expect(mocks.prepareOnboarding).not.toHaveBeenCalled();
  });
});

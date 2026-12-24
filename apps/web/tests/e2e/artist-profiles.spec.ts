import { ARTIST_PROFILE_COPY } from '@/data/artistProfileCopy';
import { expect, test } from './setup';
import { SMOKE_TIMEOUTS, waitForHydration } from './utils/smoke-test-utils';

const HERO_HEADING = ARTIST_PROFILE_COPY.hero.headline.replace(/\s+/g, ' ');

test.use({ storageState: { cookies: [], origins: [] } });

async function interceptAnalytics(page: import('@playwright/test').Page) {
  await page.route('**/api/profile/view', route =>
    route.fulfill({ status: 200, body: '{}' })
  );
  await page.route('**/api/audience/visit', route =>
    route.fulfill({ status: 200, body: '{}' })
  );
  await page.route('**/api/track', route =>
    route.fulfill({ status: 200, body: '{}' })
  );
}

async function expectNoHorizontalOverflow(
  page: import('@playwright/test').Page
) {
  const metrics = await page.evaluate(() => ({
    innerWidth: window.innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));

  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth + 1);
}

async function getViewportHeight(page: import('@playwright/test').Page) {
  const viewport = page.viewportSize();
  expect(viewport).not.toBeNull();
  return viewport?.height ?? 0;
}

async function expectFullyInViewport(
  page: import('@playwright/test').Page,
  locator: import('@playwright/test').Locator
) {
  const box = await locator.boundingBox();
  const viewportHeight = await getViewportHeight(page);

  expect(box).not.toBeNull();
  expect(box?.y ?? -1).toBeGreaterThanOrEqual(0);
  expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(
    viewportHeight
  );
}

test.describe('Artist Profiles Landing', () => {
  test.beforeEach(async ({ page }) => {
    await interceptAnalytics(page);
    await page.goto('/artist-profiles', { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);
  });

  test('hero renders with headline and CTAs', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(
      page
        .getByTestId('artist-profile-section-hero')
        .getByText(ARTIST_PROFILE_COPY.hero.subhead, { exact: true })
    ).toBeVisible();
    // Scope to the hero section: the marketing header renders an
    // identically-labelled claim CTA pointed at /signup, so an unscoped
    // role query resolves to the header link instead of the hero's
    // /start claim.
    const claimLink = page
      .getByTestId('artist-profile-section-hero')
      .getByRole('link', { name: /claim your profile/i });

    await expect(
      page.getByRole('heading', {
        name: HERO_HEADING,
      })
    ).toBeVisible();
    await expect(claimLink).toBeVisible();
    await expect(claimLink).toHaveAttribute('href', /\/start/);
    await expectFullyInViewport(page, claimLink);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: testInfo.outputPath('artist-profiles-desktop-viewport.png'),
      caret: 'initial',
    });
    await page.screenshot({
      path: testInfo.outputPath('artist-profiles-desktop-full.png'),
      fullPage: true,
      caret: 'initial',
    });
  });

  test('final CTA renders with claim form', async ({ page }) => {
    const finalCta = page.getByTestId('artist-profile-section-final-cta');
    await expect(
      finalCta.getByRole('heading', {
        name: 'Claim your profile.',
        exact: true,
      })
    ).toBeVisible();
    await expect(
      page.getByTestId('final-cta-action').getByText(/claim your profile/i)
    ).toBeVisible();
    await expect(page.getByTestId('final-cta-action')).toHaveAttribute(
      'href',
      /\/start/
    );
  });

  test('singular artist-profile alias redirects to the canonical experience', async ({
    page,
  }) => {
    await page.goto('/artist-profile', { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);

    await expect(page).toHaveURL(/\/artist-profiles$/);
    await expect(
      page.getByRole('heading', {
        name: HERO_HEADING,
      })
    ).toBeVisible();
    await expect(page.getByTestId('artist-profile-hero-product')).toHaveCount(
      1
    );
  });

  test('hero stays intact on mobile', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(
      page
        .getByTestId('artist-profile-section-hero')
        .getByText(ARTIST_PROFILE_COPY.hero.subhead, { exact: true })
    ).toBeVisible();

    await expect(
      page.getByRole('heading', {
        name: HERO_HEADING,
      })
    ).toBeVisible({
      timeout: SMOKE_TIMEOUTS.VISIBILITY,
    });
    // Same scoping as the desktop hero leg: the header's claim CTA shares
    // the accessible name and points at /signup.
    const claimLink = page
      .getByTestId('artist-profile-section-hero')
      .getByRole('link', { name: /claim your profile/i });
    await expect(claimLink).toBeVisible({
      timeout: SMOKE_TIMEOUTS.VISIBILITY,
    });
    await expectFullyInViewport(page, claimLink);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: testInfo.outputPath('artist-profiles-mobile-viewport.png'),
      caret: 'initial',
    });
    await page.screenshot({
      path: testInfo.outputPath('artist-profiles-mobile-full.png'),
      fullPage: true,
      caret: 'initial',
    });
  });

  test('canonical sections render in order and proof remains gated', async ({
    page,
  }) => {
    const sectionIds = [
      'artist-profile-section-hero',
      'artist-profile-section-outcomes',
      'artist-profile-section-capture',
      'artist-profile-section-how-it-works',
      'artist-profile-section-showcase',
      'artist-profile-section-final-cta',
    ];

    for (const sectionId of sectionIds) {
      await expect(page.getByTestId(sectionId)).toHaveCount(1);
    }

    for (const cutId of [
      'artist-profile-section-opinionated',
      'artist-profile-section-spec-wall',
      'artist-profile-section-spec-bento',
      'artist-profile-section-release-cycle',
      'artist-profile-section-faq',
    ]) {
      await expect(page.getByTestId(cutId)).toHaveCount(0);
    }

    const documentOrder = await page.evaluate(ids => {
      return ids.map(id => {
        const element = document.querySelector(`[data-testid="${id}"]`);
        return element
          ? element.getBoundingClientRect().top + window.scrollY
          : -1;
      });
    }, sectionIds);
    expect(documentOrder).toEqual([...documentOrder].sort((a, b) => a - b));

    await expect(
      page.getByTestId('artist-profile-section-social-proof')
    ).toHaveCount(0);
    await expect(page.getByTestId('artist-profile-section-trust')).toHaveCount(
      0
    );
    await expect(
      page.getByTestId('artist-profile-section-reactivation')
    ).toHaveCount(0);
    await expect(
      page.getByTestId('artist-profile-section-monetization')
    ).toHaveCount(0);
  });

  test('four fan outcomes keep a stable ledger across breakpoints', async ({
    page,
  }) => {
    await expectNoHorizontalOverflow(page);

    const outcomesSection = page.getByTestId('artist-profile-section-outcomes');
    const captureSection = page.getByTestId('artist-profile-section-capture');
    const grid = page.getByTestId('artist-profile-outcomes-grid');
    const scroller = page.getByTestId('artist-profile-outcomes-scroller');
    await outcomesSection.scrollIntoViewIfNeeded();

    await expect(grid).toBeVisible();
    await expect(scroller).toBeHidden();
    await expect(
      outcomesSection.getByTestId('artist-profile-outcome-card')
    ).toHaveCount(4);
    for (const title of ['Listen', 'Show Up', 'Support', 'Stay Close']) {
      await expect(
        outcomesSection.getByRole('heading', { name: title })
      ).toBeVisible();
    }
    const outcomesTop = await outcomesSection.evaluate(
      element => element.getBoundingClientRect().top + window.scrollY
    );
    const captureTop = await captureSection.evaluate(
      element => element.getBoundingClientRect().top + window.scrollY
    );
    expect(captureTop).toBeGreaterThan(outcomesTop);

    const startScrollY = await page.evaluate(() => window.scrollY);
    await grid.locator('li').first().hover();
    await page.mouse.wheel(0, 720);
    await page.waitForTimeout(180);
    const endScrollY = await page.evaluate(() => window.scrollY);
    expect(endScrollY).toBeGreaterThan(startScrollY);

    await expectNoHorizontalOverflow(page);

    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/artist-profiles', { waitUntil: 'domcontentloaded' });
    await waitForHydration(page);

    const mobileOutcomesSection = page.getByTestId(
      'artist-profile-section-outcomes'
    );
    await mobileOutcomesSection.scrollIntoViewIfNeeded();
    const mobileGrid = page.getByTestId('artist-profile-outcomes-grid');
    const mobileScroller = page.getByTestId('artist-profile-outcomes-scroller');
    await expect(mobileGrid).toBeVisible();
    await expect(mobileScroller).toBeHidden();
    await expect(
      mobileOutcomesSection.getByTestId('artist-profile-outcome-card')
    ).toHaveCount(4);

    await expectNoHorizontalOverflow(page);
  });

  test('capture, how-it-works, and shipped sites match the six-section plan', async ({
    page,
  }, testInfo) => {
    const captureSection = page.getByTestId('artist-profile-section-capture');
    await expect(
      captureSection.getByRole('heading', {
        name: ARTIST_PROFILE_COPY.capture.headline,
      })
    ).toBeVisible();
    const capturePreview = captureSection.getByTestId(
      'artist-profile-capture-demo'
    );
    await expect(capturePreview).toBeVisible();
    await expect(capturePreview.locator('input, button')).toHaveCount(0);

    const howSection = page.getByTestId('artist-profile-section-how-it-works');
    await expect(
      howSection.getByRole('heading', { name: 'One link. Three steps.' })
    ).toBeVisible();
    await expect(
      howSection.getByRole('heading', { name: 'Claim your profile.' })
    ).toBeVisible();
    await expect(
      howSection.getByRole('heading', {
        name: 'Connect your music and links.',
      })
    ).toBeVisible();
    await expect(
      howSection.getByRole('heading', { name: 'Share one link everywhere.' })
    ).toBeVisible();

    const showcase = page.getByTestId('artist-profile-section-showcase');
    await showcase.scrollIntoViewIfNeeded();
    await expect(showcase).toBeVisible();

    for (const viewport of [
      { name: 'desktop', width: 1440, height: 900 },
      { name: 'mobile', width: 390, height: 844 },
    ] as const) {
      await page.setViewportSize(viewport);
      await showcase.scrollIntoViewIfNeeded();
      await expectNoHorizontalOverflow(page);
      await page.screenshot({
        path: testInfo.outputPath(
          `artist-profiles-${viewport.name}-six-section.png`
        ),
        caret: 'initial',
      });
    }

    await expectNoHorizontalOverflow(page);
  });
});

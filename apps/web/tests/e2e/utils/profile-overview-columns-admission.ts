import { expect, test } from '@playwright/test';
import {
  captureStill,
  waitForSettledProfile,
  waitForSettledProfileLayout,
} from './profile-admission-layout';
import { expectedPublicProfileLayout } from './profile-desktop-surface';
import { registerProfileFeaturedArtAdmissionTests } from './profile-featured-art-admission';
import { registerProfileFeaturedShelfCaseTests } from './profile-featured-shelf-cases.test';
import { auditPublicProfileLayout } from './public-profile-layout-invariant';
import { installPublicRouteMocks } from './public-surface-helpers';

// jov.ie/tim at 1440px: the Get-updates/Payments rows painted over the
// Selected-work/Events column. The default admission fixture ships fan
// capture off (no Get updates row) and short titles, so these drive it on
// with release titles wider than any column: the two conditions the bug
// needed.
const FIXTURE_ROUTE =
  '/renders/profile-admission?layout=public&state=claimed&rail=on&titles=long';
const COLUMN_TEST_IDS = [
  'profile-desktop-secondary-grid',
  'profile-desktop-aside',
] as const;

export function registerProfileOverviewColumnTests() {
  for (const width of [1024, 1280, 1440, 1680, 1920]) {
    test(`${width}px home overview columns never overlap or overflow`, async ({
      page,
    }, testInfo) => {
      await installPublicRouteMocks(page);
      await page.setViewportSize({ width, height: 900 });
      const response = await page.goto(FIXTURE_ROUTE, {
        waitUntil: 'domcontentloaded',
      });
      expect(response?.status()).toBe(200);
      // Below the 1180px desktop breakpoint the compact shell owns the page;
      // there the audit still pins horizontal overflow.
      const layout = expectedPublicProfileLayout(width);
      await waitForSettledProfileLayout(page, layout);
      await waitForSettledProfile(page);

      if (layout === 'desktop') {
        const hero = page.getByTestId('profile-desktop-identity');
        const alerts = hero.getByRole('button', { name: 'Get Alerts' });
        await expect(alerts).toBeVisible();
        await expect(
          page.getByTestId('profile-desktop-alerts-card')
        ).toHaveCount(0);
        const lead = page.getByTestId('profile-desktop-lead-release');
        const portrait = await hero
          .getByTestId('profile-desktop-cover')
          .boundingBox();
        const artwork = await lead
          .locator(':scope > :first-child')
          .boundingBox();
        if (!portrait) throw new Error('Missing desktop portrait');
        expect(portrait).toMatchObject({ width: 176, height: 176 });
        expect(artwork).toMatchObject({
          x: portrait.x,
          width: 176,
          height: 176,
        });
        const caption = await hero.getByTestId('profile-header').boundingBox();
        if (!caption) throw new Error('Missing desktop caption');
        expect(caption.x).toBe(portrait.x + 208);
        for (const action of [
          alerts,
          lead.getByRole('link', { name: /^Listen to / }),
        ]) {
          expect(await action.boundingBox()).toMatchObject({
            x: caption.x,
            width: 136,
            height: 40,
          });
        }
        const [work, aside] = await page.evaluate(
          testIds =>
            testIds.map(testId => {
              const rect = document
                .querySelector(`[data-testid="${testId}"]`)
                ?.getBoundingClientRect();
              return rect ? { left: rect.left, right: rect.right } : null;
            }),
          [...COLUMN_TEST_IDS]
        );
        expect(work, 'work column must render').not.toBeNull();
        expect(aside, 'aside column must render').not.toBeNull();
        // Two side-by-side columns, left to right, none sharing pixels.
        expect(work!.right).toBeLessThanOrEqual(aside!.left + 1);
        expect(aside!.right).toBeLessThanOrEqual(width + 1);
      }

      // Card-level proof: no card leaves its column, no two cards in
      // different columns intersect, the column gutter is the grid gap,
      // and the document does not scroll sideways.
      const audit = await auditPublicProfileLayout(page);
      expect(audit.violations, JSON.stringify(audit, null, 2)).toEqual([]);
      const overflow = await page.evaluate(
        () =>
          Math.max(
            document.documentElement.scrollWidth,
            document.body.scrollWidth
          ) - window.innerWidth
      );
      expect(overflow, 'page must not scroll sideways').toBeLessThanOrEqual(1);
      await captureStill(page, testInfo, `home-overview-columns-${width}.png`);
    });
  }

  test('deliberate red detects overlapping home overview columns', async ({
    page,
  }) => {
    await installPublicRouteMocks(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(FIXTURE_ROUTE);
    const layout = expectedPublicProfileLayout(1440);
    expect(
      layout,
      'The sabotage only proves anything on the desktop shell'
    ).toBe('desktop');
    await waitForSettledProfileLayout(page, layout);
    expect((await auditPublicProfileLayout(page)).violations).toEqual([]);
    // Recreate the shipped bug: a support card spills out of its column
    // and paints over the neighbouring work column.
    await page.getByTestId('profile-desktop-aside').evaluate(column => {
      const card = column.firstElementChild;
      if (!(card instanceof HTMLElement)) throw new Error('aside card missing');
      card.style.marginLeft = '-160px';
    });
    const codes = (await auditPublicProfileLayout(page)).violations.map(
      violation => violation.code
    );
    expect(codes).toContain('desktop_card_outside_column');
    expect(codes).toContain('desktop_column_overlap');
  });

  // Mobile home: tabs above a cover-led featured card (JOV-17936).
  registerProfileFeaturedArtAdmissionTests();
  registerProfileFeaturedShelfCaseTests();
}

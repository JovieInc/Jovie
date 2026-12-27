import { expect, test } from './setup';

/**
 * Public document pages read as one column: the first section starts at the
 * headline's left edge. The launch page groups its content with space, not
 * with boxes or lines (JOV-18235).
 */

const VIEWPORTS = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1440, height: 900 },
] as const;

const DOCUMENT_PAGES = [
  { route: '/api-versioning', section: '#versioning-heading' },
  { route: '/developers', section: '#quickstart-heading' },
] as const;

const LAUNCH_GROUPS =
  '.system-b-launch-hero, .system-b-launch-section, .system-b-launch-logo-strip, .system-b-launch-pillar-grid, .system-b-launch-feature-grid, .system-b-launch-deeplink-grid, .system-b-launch-comparison, .system-b-launch-mini-grid';

test.describe('public page layout', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  for (const viewport of VIEWPORTS) {
    for (const { route, section } of DOCUMENT_PAGES) {
      test(`${viewport.name}: ${route} text starts at the headline's edge`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        await page.goto(route);

        const headline = await page
          .getByRole('heading', { level: 1 })
          .boundingBox();
        const text = await page.locator(section).boundingBox();
        expect(headline).not.toBeNull();
        expect(text).not.toBeNull();
        expect(Math.abs((text?.x ?? 0) - (headline?.x ?? 0))).toBeLessThan(1);
      });
    }

    test(`${viewport.name}: /launch draws no line or box around a group`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.goto('/launch');

      const groups = page.locator(LAUNCH_GROUPS);
      expect(await groups.count()).toBeGreaterThan(0);
      const lined = await groups.evaluateAll(elements =>
        elements
          .filter(
            element =>
              Number.parseFloat(getComputedStyle(element).borderBottomWidth) > 0
          )
          .map(element => element.className)
      );
      expect(lined).toEqual([]);
    });
  }
});

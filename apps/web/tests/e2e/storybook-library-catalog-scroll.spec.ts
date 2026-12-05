import { expect, test } from '@playwright/test';
import {
  hasAppFixtureCaptureState,
  prepareAppFixtureCapture,
} from '../../../../.github/scripts/pr-visual-capture-app-fixtures.mjs';

import { assertRowAlignment } from './helpers/assert-row-alignment';

const route = '/renders/surfaces/library-catalog';
const story =
  '/iframe.html?id=library-catalog-render-fixture--populated&viewMode=story';

for (const width of [390, 1440]) {
  test(`catalog table stays reachable at ${width}px`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto(story, { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('catalog-track-table')).toBeVisible();
    const before = await page.evaluate(() => ({ x: scrollX, y: scrollY }));
    const observed = await prepareAppFixtureCapture(page, route);
    expect(hasAppFixtureCaptureState(route, observed)).toBe(true);
    expect(observed?.trackModes).toEqual(['table', 'stack']);
    expect(await page.evaluate(() => ({ x: scrollX, y: scrollY }))).toEqual(
      before
    );
    expect(
      await page
        .getByTestId('catalog-track-viewport')
        .evaluate(node => node.scrollLeft)
    ).toBe(0);
    if (width === 1440) {
      await assertRowAlignment(
        page.getByTestId('catalog-track-table').locator('[data-app-table-row]'),
        32
      );
    }
    const screenshot = info.outputPath(`catalog-${width}.png`);
    await page.screenshot({ path: screenshot, fullPage: true });
    await info.attach(`catalog-${width}.png`, {
      path: screenshot,
      contentType: 'image/png',
    });
  });
}

test.describe('catalog capture rejects unusable horizontal layouts', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(story, { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('catalog-track-viewport')).toBeVisible();
  });

  test('rejects the original unbounded table', async ({ page }) => {
    await page.getByTestId('catalog-track-viewport').evaluate(node => {
      node.style.overflowX = 'visible';
      node.style.overflowY = 'visible';
    });
    await expect(prepareAppFixtureCapture(page, route, 1_000)).rejects.toThrow(
      'overflowed the document viewport'
    );
  });

  test('rejects clipping even when the document fits', async ({ page }) => {
    await page.getByTestId('catalog-track-viewport').evaluate(node => {
      node.style.overflowX = 'hidden';
    });
    await expect(prepareAppFixtureCapture(page, route, 1_000)).rejects.toThrow(
      'not a usable horizontal scroll region'
    );
  });

  test('rejects a scroll region that swallows native keyboard input', async ({
    page,
  }) => {
    await page.getByTestId('catalog-track-viewport').evaluate(node => {
      node.addEventListener('keydown', event => event.preventDefault());
    });
    await expect(prepareAppFixtureCapture(page, route, 1_000)).rejects.toThrow(
      'cannot scroll by keyboard'
    );
  });

  test('rejects a scroll region that swallows horizontal wheel input', async ({
    page,
  }) => {
    await page.getByTestId('catalog-track-viewport').evaluate(node => {
      node.addEventListener('wheel', event => event.preventDefault(), {
        passive: false,
      });
    });
    await expect(prepareAppFixtureCapture(page, route, 1_000)).rejects.toThrow(
      'cannot reach its horizontal end'
    );
  });
});

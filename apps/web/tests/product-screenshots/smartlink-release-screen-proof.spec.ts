import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { wcag22AaAxeOptions } from '@/lib/a11y-gates/wcag-standard.cjs';
import { waitForHydration } from '../e2e/utils/smoke-test-utils';
import { collectBrowserErrors } from '../visual-qa/route-quality';

type ScreenProofWindow = Window & {
  __screenProofCls?: number;
};

type ViewportMeasurement = {
  id: string;
  requestedRoute: string;
  finalUrl: string;
  decision: 'pass';
  rendered: true;
  axe: { violations: number };
  overflow: { maxHorizontalPx: number };
  interaction: { passed: true };
  cls: { value: number };
  contrast: { passed: boolean };
  runtime: {
    consoleErrors: number;
    pageErrors: number;
    failedResponses: number;
    failedRequests: number;
  };
};

/**
 * Reserved screen-certification fixture route (JOV-7127). Renders the exact
 * production `ContentSmartLinkPage` component — the registered source for
 * `web.smartlink-release` — with a seeded fixture instead of a database
 * read. See `apps/web/app/[username]/[slug]/_lib/screen-cert-fixture.ts`.
 */
const smartlinkReleaseRoute = '/jovie-screen-fixture/screen-cert-release';

const viewports = [
  { id: 'desktop', width: 1440, height: 900, inProof: true },
  { id: 'mobile', width: 390, height: 844, inProof: true },
  // Layout checks only. The screen registers desktop and mobile, and
  // certification refuses a proof that carries any other viewport.
  { id: 'mobile-375', width: 375, height: 844, inProof: false },
  { id: 'mobile-500', width: 500, height: 900, inProof: false },
] as const;

const outputRoot = path.resolve(
  process.env.SCREEN_PROOF_OUTPUT_DIR ||
    'test-results/smartlink-release-screen-browser-proof'
);
const measurementsPath = path.resolve(
  process.env.SCREEN_PROOF_MEASUREMENTS ||
    'test-results/smartlink-release-screen-browser-proof-measurements.json'
);

test('emits exact-head smartlink-release desktop and mobile evidence', async ({
  page,
}) => {
  await rm(outputRoot, { recursive: true, force: true });
  await mkdir(path.join(outputRoot, 'screenshots'), { recursive: true });
  await mkdir(path.dirname(measurementsPath), { recursive: true });
  await page.addInitScript(() => {
    const proofWindow = window as ScreenProofWindow;
    proofWindow.__screenProofCls = 0;
    new PerformanceObserver(list => {
      for (const entry of list.getEntries()) {
        const shift = entry as PerformanceEntry & {
          value?: number;
          hadRecentInput?: boolean;
        };
        if (!shift.hadRecentInput && typeof shift.value === 'number') {
          proofWindow.__screenProofCls =
            (proofWindow.__screenProofCls ?? 0) + shift.value;
        }
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });

  const measured: ViewportMeasurement[] = [];
  const browserErrors = collectBrowserErrors(page, true);
  for (const viewport of viewports) {
    await page.setViewportSize({
      width: viewport.width,
      height: viewport.height,
    });
    const response = await page.goto(smartlinkReleaseRoute, {
      waitUntil: 'domcontentloaded',
      timeout: 120_000,
    });
    expect(response?.status()).toBe(200);
    const finalUrl = new URL(page.url());
    expect(finalUrl.pathname).toBe(smartlinkReleaseRoute);
    expect(finalUrl.search).toBe('');
    expect(finalUrl.hash).toBe('');
    await waitForHydration(page);
    await page.waitForLoadState('networkidle');

    const heading = page.getByRole('heading', {
      level: 1,
      name: 'Glass Coast',
    });
    await expect(heading).toBeVisible();
    const streamGroup = page.getByRole('group', {
      name: 'Choose a streaming service',
    });
    await expect(streamGroup).toBeVisible();

    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>(resolve =>
        requestAnimationFrame(() => resolve())
      );
      await new Promise<void>(resolve =>
        requestAnimationFrame(() => resolve())
      );
    });

    if (viewport.id === 'mobile') {
      for (const name of ['Privacy', 'Report']) {
        await expect(
          page.locator('footer').getByRole('link', { name, exact: true })
        ).toBeInViewport({ ratio: 1 });
      }
    }

    const main = page.getByRole('main');
    const stage = await main.boundingBox();
    const hero = await main.locator('header').boundingBox();
    expect(stage).not.toBeNull();
    expect(hero).not.toBeNull();
    if (stage && hero) {
      const leftGutter = hero.x - stage.x;
      const rightGutter = stage.x + stage.width - (hero.x + hero.width);
      expect(
        Math.abs(leftGutter - rightGutter),
        `Release gutters at ${viewport.width}px`
      ).toBeLessThanOrEqual(1);
    }

    const menu = page.getByRole('button', { name: 'Menu', exact: true });
    await menu.click();
    const menuDrawer = page.getByTestId('release-landing-menu-drawer');
    await expect(menuDrawer).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menuDrawer).toBeHidden();
    await expect(menu).toBeFocused();

    const accessibility = await new AxeBuilder({ page })
      .options(wcag22AaAxeOptions())
      .analyze();
    expect(accessibility.violations).toEqual([]);

    const browserMetrics = await page.evaluate(() => {
      const brokenImages = Array.from(document.images)
        .filter(image => image.complete && image.naturalWidth === 0)
        .map(image => image.currentSrc || image.src);
      const proofWindow = window as ScreenProofWindow;
      return {
        brokenImages,
        cls: proofWindow.__screenProofCls ?? 0,
        horizontalOverflow: Math.max(
          0,
          document.documentElement.scrollWidth - window.innerWidth
        ),
      };
    });
    expect(browserMetrics.brokenImages).toEqual([]);
    expect(browserMetrics.horizontalOverflow).toBeLessThanOrEqual(1);
    expect(browserMetrics.cls).toBeLessThanOrEqual(0.05);
    expect(browserErrors.failedResponses).toEqual([]);
    expect(browserErrors.failedRequests).toEqual([]);
    expect(browserErrors.pageErrors).toEqual([]);
    expect(browserErrors.consoleErrors).toEqual([]);

    if (!viewport.inProof) continue;
    await page.screenshot({
      path: path.join(outputRoot, 'screenshots', `${viewport.id}.png`),
      fullPage: false,
    });
    measured.push({
      id: viewport.id,
      requestedRoute: smartlinkReleaseRoute,
      finalUrl: finalUrl.toString(),
      decision: 'pass',
      rendered: true,
      axe: { violations: accessibility.violations.length },
      overflow: { maxHorizontalPx: browserMetrics.horizontalOverflow },
      interaction: { passed: true },
      cls: { value: browserMetrics.cls },
      contrast: {
        passed: !accessibility.violations.some(
          violation => violation.id === 'color-contrast'
        ),
      },
      runtime: {
        consoleErrors: browserErrors.consoleErrors.length,
        pageErrors: browserErrors.pageErrors.length,
        failedResponses: browserErrors.failedResponses.length,
        failedRequests: browserErrors.failedRequests.length,
      },
    });
  }

  await writeFile(
    measurementsPath,
    `${JSON.stringify(
      {
        capturedAt: new Date().toISOString(),
        viewports: measured,
        activeFlow: { disclosure: false },
        historyProof: {
          separate: true,
          path: 'docs/VISUAL_TESTING_POLICY.md',
        },
        visibleActions: ['Menu', 'Listen'],
      },
      null,
      2
    )}\n`
  );
});

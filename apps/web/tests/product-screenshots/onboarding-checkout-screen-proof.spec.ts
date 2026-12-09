import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { wcag22AaAxeOptions } from '@/lib/a11y-gates/wcag-standard.cjs';
import { getPaidPlanAdditionNames } from '@/lib/billing/public-pricing-features';
import {
  PLAN_PRICES,
  PRO_PLAN_DISPLAY_NAME,
  toCents,
} from '@/lib/config/plan-prices';
import { FAN_SEND_TERMS } from '@/lib/entitlements/registry';
import { formatAmount } from '@/lib/utils/format-number';
import { waitForHydration } from '../e2e/utils/smoke-test-utils';
import { collectBrowserErrors } from '../visual-qa/route-quality';
import { assertRenderedCheckout } from './checkout-rendered-assertion';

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
  interaction: Awaited<ReturnType<typeof assertRenderedCheckout>>;
  cls: { value: number };
  contrast: { passed: boolean };
  runtime: {
    consoleErrors: number;
    pageErrors: number;
    failedResponses: number;
    failedRequests: number;
  };
};

const proofRoute = '/onboarding/checkout';

// Signed-out visitors 307 to /signin?redirect_url=/onboarding/checkout,
// including screenshot CI. /enter mints the test-auth session, then redirects
// onto the real checkout route. The page's fixture branch renders that
// route without the noop database. The pathname assertion stays exact.
const enterUrl = `/api/dev/test-auth/enter?persona=creator&redirect=${encodeURIComponent(proofRoute)}`;

const viewports = [
  { id: 'desktop', width: 1440, height: 900 },
  { id: 'mobile', width: 390, height: 844 },
  { id: 'mobile-large', width: 430, height: 932 },
  { id: 'ultrawide', width: 2560, height: 1080 },
] as const;

const expectedCheckout = {
  artist: 'Test Artist',
  handle: 'testartist',
  plan: PRO_PLAN_DISPLAY_NAME,
  price: `${formatAmount(toCents(PLAN_PRICES.pro.monthly))}/mo`,
  lifecycle: 'live',
  skipAction: 'Keep My Free Profile',
  primaryAboveFold: true,
  paidAdditions: getPaidPlanAdditionNames(),
  separateFanSendsTerms: FAN_SEND_TERMS,
} as const;

const outputRoot = path.resolve(
  process.env.SCREEN_PROOF_OUTPUT_DIR ||
    'test-results/screen-browser-proof-onboarding-checkout'
);
const measurementsPath = path.resolve(
  process.env.SCREEN_PROOF_MEASUREMENTS ||
    'test-results/screen-browser-proof-onboarding-checkout-measurements.json'
);

test('emits exact-head onboarding checkout evidence', async ({ page }) => {
  await rm(outputRoot, { recursive: true, force: true });
  await rm(measurementsPath, { force: true });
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
  let visibleActions: string[] = [];
  const browserErrors = collectBrowserErrors(page, true);
  for (const viewport of viewports) {
    await page.setViewportSize({
      width: viewport.width,
      height: viewport.height,
    });
    const response = await page.goto(enterUrl, {
      waitUntil: 'domcontentloaded',
      timeout: 120_000,
    });
    expect(response?.status()).toBe(200);
    const finalUrl = new URL(page.url());
    expect(finalUrl.pathname).toBe(proofRoute);
    expect(finalUrl.search).toBe('');
    expect(finalUrl.hash).toBe('');
    await waitForHydration(page);
    await page.waitForLoadState('networkidle');
    await expect(page.locator('body')).toBeVisible();
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>(resolve =>
        requestAnimationFrame(() => resolve())
      );
      await new Promise<void>(resolve =>
        requestAnimationFrame(() => resolve())
      );
    });

    const interaction =
      await test.step(`Verify rendered checkout on ${viewport.id}`, () =>
        assertRenderedCheckout(page, expectedCheckout));
    visibleActions = interaction.visibleActions;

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

    await page.screenshot({
      path: path.join(outputRoot, 'screenshots', `${viewport.id}.png`),
      fullPage: false,
    });
    measured.push({
      id: viewport.id,
      requestedRoute: proofRoute,
      finalUrl: finalUrl.toString(),
      decision: 'pass',
      rendered: true,
      axe: { violations: accessibility.violations.length },
      overflow: { maxHorizontalPx: browserMetrics.horizontalOverflow },
      interaction,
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
    browserErrors.consoleErrors.length = 0;
    browserErrors.pageErrors.length = 0;
    browserErrors.failedResponses.length = 0;
    browserErrors.failedRequests.length = 0;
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
        visibleActions,
      },
      null,
      2
    )}\n`
  );
});

test('rejects clipped, overlaid, inaccessible, or misleading checkout renders', async ({
  page,
}) => {
  await page.setViewportSize({ width: 430, height: 932 });
  const expected = {
    ...expectedCheckout,
    primaryAboveFold: false,
  };
  const markup = `
    <style>
      body { margin: 0 }
      main { height: 100vh; overflow-y: auto }
      button { display: block; margin: 20px 0 }
    </style>
    <main>
      <h1>Upgrade To ${expected.plan}</h1>
      <p>Your profile is live at jov.ie/${expected.handle}.</p>
      <p>${expected.artist}</p>
      <p>@${expected.handle}</p>
      <div data-testid="onboarding-checkout-offer-card">
        <ul>${expected.paidAdditions.map(label => `<li>${label}</li>`).join('')}</ul>
        <p>${expected.separateFanSendsTerms}</p>
      </div>
      <div style="height: 1000px"></div>
      <p>${expected.price}</p>
      <button>Upgrade to ${expected.plan}</button>
      <button>${expected.skipAction}</button>
    </main>`;

  await page.setContent(markup);
  await expect(
    assertRenderedCheckout(page, { ...expected, primaryAboveFold: true })
  ).rejects.toThrow('fully in the initial viewport');

  await page.addStyleTag({ content: 'main { overflow-y: hidden }' });
  await expect(assertRenderedCheckout(page, expected)).rejects.toThrow(
    'fully in view after user scroll'
  );

  await page.setContent(markup);
  const interaction = await assertRenderedCheckout(page, expected);
  expect(interaction.initialCtaBounds.y).toBeGreaterThan(
    interaction.viewport.height
  );
  expect(interaction.reachableCtaBounds.y).toBeLessThan(
    interaction.viewport.height
  );

  await page.setContent(markup.replace('height: 1000px', 'height: 200px'));
  await page.evaluate(() => {
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:1';
    document.body.append(overlay);
  });
  await expect(assertRenderedCheckout(page, expected)).rejects.toThrow(
    'intercepts pointer events'
  );

  await page.setContent(markup.replace('</main>', '<p>Artist Name</p></main>'));
  await expect(assertRenderedCheckout(page, expected)).rejects.toThrow(
    'must not contain placeholder copy'
  );

  await page.setContent(
    markup.replace(
      '</main>',
      '<p>Your page goes live once verified.</p></main>'
    )
  );
  await expect(assertRenderedCheckout(page, expected)).rejects.toThrow(
    'must not describe a contradictory profile state'
  );

  const shortMarkup = markup.replace('height: 1000px', 'height: 200px');
  const upgradeButton = `<button>Upgrade to ${expected.plan}</button>`;
  const controls = [
    {
      name: 'missing upgrade action',
      broken: shortMarkup.replace(upgradeButton, ''),
      message: 'Checkout upgrade action is missing',
    },
    {
      name: 'clipped plan heading',
      broken: shortMarkup.replace(
        '<h1>',
        '<h1 style="width:2ch;white-space:nowrap;overflow:hidden">'
      ),
      message: 'Checkout has clipped text',
    },
    {
      name: 'keyboard skips the upgrade action',
      broken: shortMarkup.replace(
        upgradeButton,
        upgradeButton.replace('<button>', '<button tabindex="-1">')
      ),
      message: 'Tab must reach the upgrade action before the free action',
    },
    {
      name: 'missing keyboard focus indicator',
      broken: shortMarkup.replace(
        '</style>',
        'button:focus { outline: none; box-shadow: none }</style>'
      ),
      message: 'Keyboard focus indicator on the upgrade action',
    },
    {
      name: 'wrong amount on the billing line',
      broken: shortMarkup.replace(expected.price, '$999.00/mo'),
      message: 'Checkout price or billing interval is incorrect',
    },
    {
      name: 'false billing claim despite the correct price',
      broken: shortMarkup.replace(
        '</main>',
        "<p>After your trial, you'll be charged.</p></main>"
      ),
      message: 'Checkout contains a forbidden billing claim',
    },
  ];
  for (const control of controls) {
    await test.step(control.name, async () => {
      await page.setContent(control.broken);
      await expect(assertRenderedCheckout(page, expected)).rejects.toThrow(
        control.message
      );
      await page.setContent(shortMarkup);
      const valid = await assertRenderedCheckout(page, expected);
      expect(valid.keyboard.tabOrder).toEqual([
        `Upgrade to ${expected.plan}`,
        expected.skipAction,
      ]);
    });
  }
});

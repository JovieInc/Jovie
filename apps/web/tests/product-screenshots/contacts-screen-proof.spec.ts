import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { SCREEN_CERT_CONTACTS_SELECTED_NAME } from '@/app/api/dashboard/contacts/_lib/screen-cert-fixture';
import { wcag22AaAxeOptions } from '@/lib/a11y-gates/wcag-standard.cjs';
import { waitForHydration } from '../e2e/utils/smoke-test-utils';
import { collectBrowserErrors } from '../visual-qa/route-quality';
import { createApiRequestSettler } from './_lib/api-request-settler';
import { createAppShellDegradedTolerance } from './_lib/app-shell-degraded-tolerance';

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

const proofRoute = '/app/contacts';

// Secretless synthetic creator bypass: /enter mints test-mode cookies for a
// reserved synthetic profile without touching the noop DATABASE_URL this
// producer job runs against. That profile id is the exact reservation
// GET /api/dashboard/contacts (route.ts) checks via
// isScreenCertAppShellFixtureProfile() before ever calling withDbSessionTx —
// see apps/web/app/api/dashboard/contacts/_lib/screen-cert-fixture.ts.
const enterUrl = `/api/dev/test-auth/enter?persona=creator&redirect=${encodeURIComponent(proofRoute)}`;

// Contact rows render `${personName} @ ${companyName}` (columns.tsx) — match
// on the person's name rather than the full combined string.

// Shared with tasks-screen-proof.spec.ts — both mount the full
// authenticated app shell and see the same unrelated chrome-widget
// degradation. See app-shell-degraded-tolerance.ts for the rationale and
// exact allowlist; a real failure from this producer's own fixtured
// endpoint (GET /api/dashboard/contacts) still fails this proof.
const {
  isExpectedDegradedResponse,
  unexpectedDegradedConsoleErrors,
  isExpectedDegradedRequestFailure,
} = createAppShellDegradedTolerance(proofRoute);

const viewports = [
  { id: 'desktop', width: 1440, height: 900 },
  { id: 'mobile', width: 390, height: 900 },
] as const;

const outputRoot = path.resolve(
  process.env.SCREEN_PROOF_OUTPUT_DIR || 'test-results/screen-browser-proof'
);
const measurementsPath = path.resolve(
  process.env.SCREEN_PROOF_MEASUREMENTS ||
    'test-results/screen-browser-proof-measurements.json'
);

test('emits exact-head contacts desktop and mobile evidence', async ({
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
  const settleApiRequests = createApiRequestSettler(page);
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
    await waitForHydration(page);

    // Like TasksPageClient, the app shell can mount more than one layout
    // instance carrying this testid (CSS-hidden, not unmounted) — scope to
    // the one actually visible at the current viewport.
    const root = page.locator('[data-testid="contacts-table"]:visible');
    await expect(root).toBeVisible();

    // Select a contact so the capture shows the populated list plus the
    // open detail sidebar, per JOV-7127-pattern review parity with Pen.
    // The server-rendered row is visible before React attaches its handler, so
    // an early click is dropped: repeat it until the sidebar opens.
    const header = page.locator(
      '[data-testid="contact-detail-entity-header"]:visible'
    );
    await expect(async () => {
      await root
        .getByText(SCREEN_CERT_CONTACTS_SELECTED_NAME, { exact: false })
        .click();
      await expect(header).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });

    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise<void>(resolve =>
        requestAnimationFrame(() => resolve())
      );
      await new Promise<void>(resolve =>
        requestAnimationFrame(() => resolve())
      );
    });

    const accessibility = await new AxeBuilder({ page })
      .include('[data-testid="contacts-table"]')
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
    await settleApiRequests();
    const unexpectedFailedResponses = browserErrors.failedResponses.filter(
      entry => !isExpectedDegradedResponse(entry)
    );
    const unexpectedConsoleErrors = unexpectedDegradedConsoleErrors(
      browserErrors.consoleErrors,
      browserErrors.failedResponses.length - unexpectedFailedResponses.length
    );
    const unexpectedFailedRequests = browserErrors.failedRequests.filter(
      entry => !isExpectedDegradedRequestFailure(entry)
    );
    expect(unexpectedFailedResponses).toEqual([]);
    expect(unexpectedFailedRequests).toEqual([]);
    expect(browserErrors.pageErrors).toEqual([]);
    expect(unexpectedConsoleErrors).toEqual([]);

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
      interaction: { passed: true },
      cls: { value: browserMetrics.cls },
      contrast: {
        passed: !accessibility.violations.some(
          violation => violation.id === 'color-contrast'
        ),
      },
      runtime: {
        consoleErrors: unexpectedConsoleErrors.length,
        pageErrors: browserErrors.pageErrors.length,
        failedResponses: unexpectedFailedResponses.length,
        failedRequests: unexpectedFailedRequests.length,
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
        visibleActions: ['Select contact'],
      },
      null,
      2
    )}\n`
  );
});

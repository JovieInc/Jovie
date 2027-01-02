import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { APP_ROUTES } from '@/constants/routes';
import { MARKETING_EXACT_PUBLIC_ROUTE_TARGETS } from '@/data/marketing';
import { MARKETING_EXACT_ROUTE_VISUAL_QA_ENTRIES } from '@/lib/agent-os/visual-qa/coverage';
import { SCREENSHOT_VIEWPORTS } from '@/lib/screenshots/registry';
import { measureBufferedLayoutShifts } from '../helpers/cls-measurement';
import { expectedMarketingDocumentPath } from '../helpers/marketing-document-path';
import {
  assertRegisteredQualityChecks,
  collectBrowserErrors,
  isRouteCoverageEntry,
} from '../visual-qa/route-quality';
import {
  assertNoDevOverlays,
  hideTransientUI,
  prepareImagesForScreenshot,
  SCREENSHOT_CLOCK_ISO,
  TIMEOUTS,
  waitForSettle,
} from './helpers';
import { resolveScreenshotSourceGitSha } from './source-provenance';

const MOBILE_CODE_EXAMPLES: Readonly<Record<string, RegExp>> = {
  '/developers': /RateLimit-Policy: "public-artist"/,
  '/cli': /npx -y @jovie\/cli link USRC17607839/,
};

const sourceGitSha = resolveScreenshotSourceGitSha();

test.describe('Exact marketing route screenshots', () => {
  test.describe.configure({ mode: 'parallel', retries: 0 });

  for (const target of MARKETING_EXACT_PUBLIC_ROUTE_TARGETS) {
    for (const viewport of target.viewports) {
      test(`${target.url} ${viewport}`, async ({ page }, testInfo) => {
        test.setTimeout(120_000);

        const coverageEntry = MARKETING_EXACT_ROUTE_VISUAL_QA_ENTRIES.find(
          entry =>
            isRouteCoverageEntry(entry) &&
            entry.source.sourcePath === target.sourcePath &&
            entry.id.endsWith(`-${viewport}`)
        );
        if (!coverageEntry || !isRouteCoverageEntry(coverageEntry)) {
          throw new Error(
            `Missing Visual QA coverage registration for ${target.url} ${viewport}`
          );
        }

        expect(
          sourceGitSha,
          'Exact-head screenshot evidence requires a clean full source SHA'
        ).toMatch(/^[0-9a-f]{40}$/);

        await page.clock.setFixedTime(new Date(SCREENSHOT_CLOCK_ISO));
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.setViewportSize(SCREENSHOT_VIEWPORTS[viewport]);
        const browserErrors = collectBrowserErrors(
          page,
          coverageEntry.qualityChecks?.includes('console-errors') ?? false
        );

        const response = await page.goto(target.fixturePath, {
          waitUntil: 'domcontentloaded',
          timeout: TIMEOUTS.NAVIGATION,
        });
        const documentStatus = response?.status() ?? 0;
        const finalPath = new URL(page.url()).pathname;
        expect(new URL(page.url()).origin, target.url).toBe(
          new URL(testInfo.project.use.baseURL as string).origin
        );
        expect(documentStatus, target.url).toBeLessThan(400);
        expect(finalPath, `${target.url} redirected`).toBe(
          await expectedMarketingDocumentPath(target.expectedPath, response)
        );
        await expect(
          page.locator(target.expectedRuntimeSelector).first()
        ).toBeVisible({ timeout: TIMEOUTS.CONTENT_VISIBLE });

        await waitForSettle(page, 1_000);
        await hideTransientUI(page);
        await assertNoDevOverlays(page);
        await assertRegisteredQualityChecks(page, coverageEntry);
        const codeExample = MOBILE_CODE_EXAMPLES[target.url];
        if (viewport === 'mobile' && codeExample) {
          const codeBlock =
            target.url === '/cli'
              ? page.getByTestId('cli-hero-command')
              : page.locator('pre').filter({ hasText: codeExample });
          expect(
            await codeBlock.evaluate(
              block => block.scrollWidth <= block.clientWidth
            ),
            `${target.url} code sample fits without horizontal scrolling`
          ).toBe(true);
        }
        await prepareImagesForScreenshot(page);

        const screenshotPath = testInfo.outputPath('marketing-route.png');
        await page.screenshot({
          animations: 'disabled',
          fullPage: true,
          path: screenshotPath,
          type: 'png',
        });
        expect(
          browserErrors.consoleErrors,
          `${coverageEntry.id} browser console`
        ).toEqual([]);
        expect(
          browserErrors.pageErrors,
          `${coverageEntry.id} page errors`
        ).toEqual([]);
        expect(
          browserErrors.failedResponses,
          `${coverageEntry.id} HTTP failures`
        ).toEqual([]);
        expect(
          browserErrors.failedRequests,
          `${coverageEntry.id} request failures`
        ).toEqual([]);

        const screenshotSha256 = createHash('sha256')
          .update(await readFile(screenshotPath))
          .digest('hex');

        const receiptPath = testInfo.outputPath('receipt.json');
        await writeFile(
          receiptPath,
          `${JSON.stringify(
            {
              schemaVersion: 'marketing-route-evidence/v1',
              buildMode: process.env.SCREENSHOT_BUILD_MODE ?? 'unknown',
              capturedAt: new Date().toISOString(),
              coverageId: coverageEntry.id,
              documentStatus,
              finalPath,
              route: target.url,
              fixturePath: target.fixturePath,
              qualityChecks: coverageEntry.qualityChecks,
              routeDisposition: target.disposition,
              screenshotSha256,
              sourcePath: target.sourcePath,
              sourceGitSha,
              stateMatrix: target.stateMatrix,
              viewport,
            },
            null,
            2
          )}\n`,
          'utf8'
        );

        await testInfo.attach('marketing-route-screenshot', {
          contentType: 'image/png',
          path: screenshotPath,
        });
        await testInfo.attach('marketing-route-receipt', {
          contentType: 'application/json',
          path: receiptPath,
        });
      });
    }
  }
});

test.describe('Pre-save countdown contrast', () => {
  test.describe.configure({ mode: 'parallel', retries: 0 });

  // The demo release is always ~3 weeks out relative to the page clock, so the
  // countdown renders days, hours and minutes (never years).
  const scenarios = [
    {
      name: 'days, hours and minutes',
      now: new Date('2026-10-29T12:00:00.000Z'),
      units: ['D', 'H', 'M'],
    },
  ];

  for (const viewport of ['desktop', 'mobile'] as const) {
    for (const scenario of scenarios) {
      test(`${scenario.name} units stay readable on ${viewport}`, async ({
        page,
      }) => {
        await page.clock.setFixedTime(scenario.now);
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.setViewportSize(SCREENSHOT_VIEWPORTS[viewport]);
        await page.goto(APP_ROUTES.PRODUCT_PRE_SAVE);
        const countdown = page.getByTestId('pre-save-countdown');
        for (const unit of scenario.units) {
          await expect(
            countdown.getByText(unit, { exact: true })
          ).toBeVisible();
        }

        const results = await new AxeBuilder({ page })
          .include('[data-testid="pre-save-countdown"]')
          .withRules(['color-contrast'])
          .analyze();
        expect(results.violations).toEqual([]);
        expect(results.incomplete).toEqual([]);
        expect(results.passes.map(result => result.id)).toContain(
          'color-contrast'
        );
      });
    }
  }
});

test.describe('Marketing auth-entry prefetch boundary', () => {
  test.describe.configure({ retries: 0 });
  for (const route of [
    '/new',
    '/voice',
    '/support',
    '/artist-profiles',
    '/artist-notifications',
    '/smart-links',
    '/launch',
  ]) {
    test(`auth-entry waits for visitor intent on ${route}`, async ({
      page,
    }) => {
      const speculativeAuthRequests: string[] = [];
      const authRequestFailures: string[] = [];
      page.on('request', request => {
        const url = new URL(request.url());
        if (
          ['/signup', '/signin', '/start', '/app/chat', '/waitlist'].includes(
            url.pathname
          ) &&
          request.headers()['next-router-prefetch'] === '1'
        ) {
          speculativeAuthRequests.push(url.pathname);
        }
      });
      page.on('requestfailed', request => {
        const url = new URL(request.url());
        if (
          ['/signup', '/signin', '/start', '/app/chat', '/waitlist'].includes(
            url.pathname
          )
        ) {
          authRequestFailures.push(
            `${url.pathname} ${request.failure()?.errorText ?? 'unknown'}`
          );
        }
      });
      await page.setViewportSize(
        route === '/artist-profiles'
          ? { width: 390, height: 844 }
          : { width: 1440, height: 900 }
      );
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      const authLinks = page.locator(
        'a[href="/signup"]:visible, a[href^="/signup?"]:visible, a[href="/signin"]:visible, a[href^="/signin?"]:visible, a[href="/start"]:visible, a[href^="/start?"]:visible, a[href="/app/chat"]:visible, a[href^="/app/chat?"]:visible, a[href="/waitlist"]:visible, a[href^="/waitlist?"]:visible'
      );
      expect(await authLinks.count(), `${route} auth actions`).toBeGreaterThan(
        0
      );
      for (const authLink of await authLinks.all()) {
        await authLink.scrollIntoViewIfNeeded();
        await expect(authLink).toBeVisible();
        await authLink.focus();
        await authLink.hover();
        await waitForSettle(page, 1_000);
      }
      expect(speculativeAuthRequests, `${route} speculative auth work`).toEqual(
        []
      );
      expect(authRequestFailures, `${route} pre-intent auth failures`).toEqual(
        []
      );
    });
  }
});

test.describe('Public footer incremental content stability', () => {
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
    { width: 1440, height: 1600 },
  ]) {
    test(`expanded footer keeps its origin at ${viewport.width}x${viewport.height}`, async ({
      browser,
    }) => {
      test.setTimeout(30_000);
      // Isolate the server-rendered shell from hydration. Removing and restoring
      // the existing navigation models its arrival after the CTA HTML has painted.
      const context = await browser.newContext({
        viewport,
        javaScriptEnabled: false,
        reducedMotion: 'reduce',
      });
      try {
        const page = await context.newPage();
        await page.goto('/about', { waitUntil: 'load' });
        const footer = page.getByTestId('marketing-footer');
        const originalTop = (await footer.boundingBox())?.y;
        expect(originalTop).toBeDefined();
        const navigation = await footer
          .getByRole('navigation', { name: 'Footer', exact: true })
          .elementHandle();
        expect(navigation).not.toBeNull();
        if (!navigation) throw new Error('Missing expanded footer navigation');
        await navigation.evaluate(element => {
          const marker = document.createComment(
            'incremental-footer-navigation'
          );
          element.before(marker);
          (element as HTMLElement & { restoreMarker?: Comment }).restoreMarker =
            marker;
          element.remove();
        });
        await page.waitForTimeout(250);
        const partialTop = (await footer.boundingBox())?.y;
        await navigation.evaluate(element => {
          const marker = (element as HTMLElement & { restoreMarker?: Comment })
            .restoreMarker;
          if (!marker) throw new Error('Missing incremental footer marker');
          marker.replaceWith(element);
        });
        await page.waitForTimeout(250);
        const restoredTop = (await footer.boundingBox())?.y;
        expect(partialTop, 'partial footer origin').toBe(originalTop);
        expect(restoredTop, 'complete footer origin').toBe(originalTop);
      } finally {
        await context.close();
      }
    });
  }
});

test.describe('UTM links hero panel stability', () => {
  for (const width of [390, 768, 1024, 1440]) {
    test(`share menu at ${width}px is final in the server HTML`, async ({
      browser,
      baseURL,
    }) => {
      // A client island that grew after load once pushed this hero copy
      // (CLS 0.0686). The Share menu is server-rendered and has no client
      // state, so the hero must lay out the same with and without scripts:
      // the copy, the panel, the menu columns and the next band.
      const measureAt = async (javaScriptEnabled: boolean) => {
        const context = await browser.newContext({
          baseURL,
          viewport: { width, height: 900 },
          javaScriptEnabled,
          reducedMotion: 'reduce',
          colorScheme: 'dark',
        });
        try {
          const page = await context.newPage();
          const response = await page.goto('/product/utm-links', {
            waitUntil: 'load',
          });
          expect(response?.status()).toBe(200);
          await page.evaluate(() => document.fonts.ready);
          const showcase = page.getByTestId('share-menu-showcase');
          await expect(showcase.getByRole('list')).toHaveCount(3);
          return {
            copy: await page
              .getByRole('heading', { level: 1, name: 'UTM links' })
              .boundingBox(),
            panel: await page.getByTestId('utm-links-panel').boundingBox(),
            menus: await Promise.all(
              (await showcase.getByRole('list').all()).map(menu =>
                menu.boundingBox()
              )
            ),
            footer: await page
              .locator('footer, [role="contentinfo"]')
              .first()
              .boundingBox(),
          };
        } finally {
          await context.close();
        }
      };

      const serverOnly = await measureAt(false);
      expect(
        await measureAt(true),
        'scripts must not change hero layout'
      ).toEqual(serverOnly);
    });
  }
});

test.describe('Narrow product hero reservations', () => {
  for (const route of [APP_ROUTES.PRODUCT_ISRC]) {
    for (const width of [320, 390, 1440]) {
      test(`${route} follows its rendered rows at ${width}px`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 844 });
        const response = await page.goto(route, { waitUntil: 'load' });
        expect(response?.status()).toBe(200);
        expect(new URL(page.url()).pathname).toBe(route);
        await page.evaluate(() => document.fonts.ready);
        const media = page.locator('.marketing-feature-hero__media');
        await expect(
          media.locator('.marketing-feature-hero__panel')
        ).toBeVisible();
        const { cls } = await measureBufferedLayoutShifts(page);
        expect(cls).toBeLessThanOrEqual(0.05);
        // The first chunk needs a floor. Once streamed, the rows themselves
        // own the height, including when another font wraps a label differently.
        const heights = await media.evaluate(shell => {
          const height = () => shell.getBoundingClientRect().height;
          const rendered = height();
          const children = Array.from(shell.childNodes);
          shell.replaceChildren();
          const reserved = height();
          shell.replaceChildren(...children);
          shell.removeAttribute('data-hero-media');
          return { rendered, reserved, natural: height() };
        });
        expect(heights.reserved).toBeGreaterThan(0);
        expect(heights.rendered).toBe(heights.natural);
      });
    }
  }

  for (const [route, proofId] of [
    [APP_ROUTES.PRODUCT_LINK_ANALYTICS, 'link-analytics-panel'],
  ] as const) {
    for (const width of [320, 390, 1440]) {
      test(`${route} keeps the centered hero and proof stable at ${width}px`, async ({
        page,
      }) => {
        await page.setViewportSize({
          width,
          height: width === 1440 ? 900 : 844,
        });
        await page.emulateMedia({ reducedMotion: 'reduce' });
        const response = await page.goto(route, { waitUntil: 'load' });
        expect(response?.status()).toBe(200);
        expect(new URL(page.url()).pathname).toBe(route);
        await page.evaluate(() => document.fonts.ready);
        const hero = page.getByTestId('marketing-section-hero');
        const proof = hero.getByTestId(proofId);
        await expect(proof).toBeVisible();
        const bounds = await hero.evaluate(element => {
          const heading = element.querySelector('h1')!;
          const range = document.createRange();
          range.selectNodeContents(heading);
          const text = range.getBoundingClientRect();
          const box = heading.getBoundingClientRect();
          return {
            headingVisible:
              text.bottom <= box.bottom && text.right <= box.right,
            pageWidth: document.documentElement.scrollWidth,
          };
        });
        expect(bounds.headingVisible).toBe(true);
        expect(bounds.pageWidth).toBeLessThanOrEqual(width + 1);
        const { cls } = await measureBufferedLayoutShifts(page);
        expect(cls).toBeLessThanOrEqual(0.05);
      });
    }
  }
});

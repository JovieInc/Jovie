import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { devices, expect, test } from '@playwright/test';
import { PRODCERT_ADMIN_READBACK_EMAIL } from '@/lib/synthetic/prodcert-identities';
import { syntheticBrowser } from '../../../../scripts/lib/synthetic-browser.cjs';
import { prepareProductionAuthEmailForm } from './utils/production-auth-interaction';
import { waitForProductionAuthOtp } from './utils/production-auth-otp';

/**
 * Admin page screenshots for founder review (Daniel Kang book preview).
 *
 * Runs only from `.github/workflows/admin-page-shots.yml` through
 * `playwright.admin-page-shots.config.ts` (the default config never matches it), which sets
 * ADMIN_PAGE_SHOTS_OUT under $RUNNER_TEMP and DATABASE_URL from Doppler prd.
 * It signs in as the time-boxed admin readback fixture the same way the
 * production smoke does, opens each allowed admin page read-only (navigation
 * only, no clicks), and writes one desktop and one phone PNG per page plus a
 * manifest. Nothing here uploads anything: the workflow's publish step puts
 * the PNGs on a private Linear issue and fails if any is readable without
 * sign-in. Any page that 404s, redirects away or renders an error fails the
 * run loudly rather than producing a misleading picture.
 */

const OUT_DIR = process.env.ADMIN_PAGE_SHOTS_OUT?.trim() ?? '';
const RAW_PATHS = process.env.ADMIN_PAGE_SHOTS_PATHS?.trim() ?? '';

/**
 * Read-only admin pages this job may capture. Widen only with a review.
 * Ovie Home, chat and library cover the O presence surfaces (sidebar O,
 * page composer O, floating composer); each is exact, with no query.
 */
export const ADMIN_PAGE_SHOT_ALLOWLIST =
  /^(?:\/app\/book-preview\?author=[A-Za-z0-9%+.'-]{1,80}|\/app\/(?:ov|chat|library))$/u;

const SIZES = [
  {
    name: 'desktop',
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    isMobile: false,
    userAgent: devices['Desktop Chrome'].userAgent,
  },
  {
    name: 'phone',
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    userAgent: devices['iPhone 14'].userAgent,
  },
] as const;

const ERROR_SURFACE =
  /application error|something went wrong|internal server error|page not found/iu;

function slugFor(path: string): string {
  return path
    .replace(/[^A-Za-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .toLowerCase()
    .slice(0, 60);
}

test.use({ storageState: { cookies: [], origins: [] } });

test.describe('Admin page shots @admin-page-shots', () => {
  test.describe.configure({ mode: 'serial' });

  test('capture allowed admin pages on desktop and phone', async ({
    browser,
    page,
  }, testInfo) => {
    if (!OUT_DIR)
      throw new Error(
        'ADMIN_PAGE_SHOTS_OUT is unset: run this only from admin-page-shots.yml.'
      );
    test.setTimeout(240_000);

    const paths = RAW_PATHS.split('\n')
      .map(line => line.trim())
      .filter(Boolean);
    expect(paths.length, 'at least one page to capture').toBeGreaterThan(0);
    for (const path of paths) {
      expect(
        ADMIN_PAGE_SHOT_ALLOWLIST.test(path),
        `page ${path} is not on the admin page shot allowlist`
      ).toBe(true);
    }

    const baseUrl = testInfo.project.use.baseURL;
    if (typeof baseUrl !== 'string' || !/^https:\/\//u.test(baseUrl)) {
      throw new Error('Admin page shots need an exact https baseURL.');
    }
    const origin = new URL(baseUrl).origin;

    await page.goto('/signin', { waitUntil: 'domcontentloaded' });
    const { submitButton } = await prepareProductionAuthEmailForm(
      page,
      PRODCERT_ADMIN_READBACK_EMAIL
    );
    const requestedAt = Date.now();
    await submitButton.click();
    const codeInput = page
      .locator(
        'form[data-auth-email-code-step="code"] [data-testid="otp-autofill-input"], form[data-auth-email-code-step="code"] input[name="code"], form[data-auth-email-code-step="code"] input[autocomplete="one-time-code"], form[data-auth-email-code-step="code"] input[inputmode="numeric"]'
      )
      .first();
    await expect(codeInput).toBeVisible({ timeout: 15_000 });
    const code = await waitForProductionAuthOtp({
      email: PRODCERT_ADMIN_READBACK_EMAIL,
      startedAtMs: requestedAt,
    });
    await codeInput.fill(code);
    await page.waitForURL(
      url => url.origin === origin && url.pathname.startsWith('/app'),
      { timeout: 30_000 }
    );
    const signedIn = await page.context().storageState();

    mkdirSync(OUT_DIR, { recursive: true });
    const manifest: Array<Record<string, unknown>> = [];

    for (const path of paths) {
      for (const size of SIZES) {
        const context = await browser.newContext(
          syntheticBrowser({
            baseURL: origin,
            storageState: signedIn,
            userAgent: size.userAgent,
            viewport: size.viewport,
            deviceScaleFactor: size.deviceScaleFactor,
            isMobile: size.isMobile,
            hasTouch: size.isMobile,
            colorScheme: 'dark',
          })
        );
        try {
          const shotPage = await context.newPage();
          const response = await shotPage.goto(path, {
            waitUntil: 'networkidle',
            timeout: 60_000,
          });
          const status = response?.status() ?? 0;
          const finalUrl = new URL(shotPage.url());
          const title = await shotPage.title();
          const bodyText = (await shotPage.locator('body').innerText()).slice(
            0,
            4_000
          );
          const wanted = new URL(path, origin);
          expect(status, `${path} (${size.name}) HTTP status`).toBe(200);
          expect(
            finalUrl.pathname,
            `${path} (${size.name}) redirected away`
          ).toBe(wanted.pathname);
          expect(
            ERROR_SURFACE.test(title) ||
              ERROR_SURFACE.test(bodyText.slice(0, 400)),
            `${path} (${size.name}) rendered an error surface`
          ).toBe(false);
          const file = `${slugFor(path)}-${size.name}.png`;
          await shotPage.screenshot({
            path: join(OUT_DIR, file),
            fullPage: true,
            animations: 'disabled',
          });
          manifest.push({ path, size: size.name, file, status, title });
        } finally {
          await context.close();
        }
      }
    }

    writeFileSync(
      join(OUT_DIR, 'manifest.json'),
      `${JSON.stringify({ origin, shots: manifest }, null, 2)}\n`
    );
  });
});

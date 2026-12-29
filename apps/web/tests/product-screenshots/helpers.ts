/**
 * Shared helpers for product screenshot specs.
 */

import { join, resolve } from 'node:path';
import { Page } from '@playwright/test';

export const TIMEOUTS = {
  NAVIGATION: 90_000,
  CONTENT_VISIBLE: 20_000,
  SIDEBAR_VISIBLE: 10_000,
  SETTLE: 3_000,
} as const;

const WEB_ROOT = resolve(__dirname, '../..');

export const CATALOG_OUTPUT_DIR = join(
  WEB_ROOT,
  'screenshot-catalog',
  'current'
);
export const PUBLIC_EXPORT_DIR = join(
  WEB_ROOT,
  'public',
  'product-screenshots'
);
export const SCREENSHOT_CLOCK_ISO = '2026-04-15T16:00:00.000Z';

/** Resolve a scenario's `fixedNow` (ISO or `'capture-week'`) to a Date. */
export function resolveScreenshotClock(
  fixedNow: string | undefined,
  now: Date = new Date()
): Date {
  if (fixedNow === 'capture-week') {
    const monday = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 16)
    );
    monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
    return monday;
  }
  return new Date(fixedNow ?? SCREENSHOT_CLOCK_ISO);
}

/**
 * Selectors for dev overlays that must be hidden before capturing screenshots.
 * Exported so tests can verify this list stays comprehensive.
 *
 * Some selectors target library internals (#vercel-toolbar) and may need
 * updating when upgrading @vercel/toolbar.
 */
export const DEV_OVERLAY_SELECTORS = [
  // Toasts & notifications
  '[data-sonner-toaster]',
  // Cookie consent
  '[data-testid="cookie-banner"], [data-cookie-banner]',
  // Tooltips
  '[role="tooltip"]',
  // Intercom chat widget
  '#intercom-container, .intercom-lightweight-app',
  // Vercel toolbar — internal ID, check on @vercel/toolbar upgrade
  '#vercel-toolbar',
  // Next.js dev overlays
  '[data-nextjs-dialog-overlay]',
  '[data-nextjs-toast]',
  '[data-nextjs-dev-tools-button]',
  'nextjs-portal',
  '#nextjs-dev-tools-menu',
  '#nextjs__container_errors_label',
  // Next.js dev build indicator — explicit selector in case nextjs-portal doesn't catch it
  '[data-nextjs-build-indicator]',
] as const;

const DEV_OVERLAY_TEXT_PATTERNS = [
  '\\b\\d+\\s+Issue(s)?\\b',
  'Unhandled Runtime Error',
  'Build Error',
  'Hydration failed',
  'In HTML,\\s*<button>\\s*cannot be a descendant',
] as const;

/** Wait for network to settle and animations to finish */
export async function waitForSettle(page: Page, ms: number = TIMEOUTS.SETTLE) {
  await page.waitForLoadState('domcontentloaded').catch(() => {});
  await page.waitForTimeout(ms);
}

/** Hide transient UI that shouldn't appear in marketing screenshots */
export async function hideTransientUI(page: Page) {
  await page.evaluate((selectors: readonly string[]) => {
    const hide = (selector: string) =>
      document
        .querySelectorAll(selector)
        .forEach(el => ((el as HTMLElement).style.display = 'none'));

    for (const selector of selectors) {
      hide(selector);
    }
  }, DEV_OVERLAY_SELECTORS);
}

/**
 * Assert that no dev overlays are visible on the page.
 * Call after hideTransientUI() and before page.screenshot() to catch regressions.
 */
export async function assertNoDevOverlays(page: Page) {
  const results = await page.evaluate(
    ({
      selectors,
      textPatterns,
    }: {
      readonly selectors: readonly string[];
      readonly textPatterns: readonly string[];
    }) => {
      const visible: string[] = [];
      for (const selector of selectors) {
        const els = document.querySelectorAll(selector);
        for (const el of els) {
          const htmlEl = el as HTMLElement;
          const style = window.getComputedStyle(htmlEl);
          if (style.display !== 'none' && style.visibility !== 'hidden') {
            visible.push(selector);
            break;
          }
        }
      }
      const visibleText = document.body.innerText;
      for (const pattern of textPatterns) {
        if (new RegExp(pattern, 'i').test(visibleText)) {
          visible.push(pattern);
        }
      }
      return visible;
    },
    {
      selectors: DEV_OVERLAY_SELECTORS,
      textPatterns: DEV_OVERLAY_TEXT_PATTERNS,
    }
  );

  if (results.length > 0) {
    throw new Error(
      `Dev overlay(s) still visible before screenshot: ${results.join(', ')}`
    );
  }
}

/** Screenshot one element, keeping `padding` page pixels around it. */
export async function captureLocator(
  page: Page,
  selector: string,
  path: string,
  padding = 0
) {
  const target = page.locator(selector).first();
  if (padding === 0) {
    await target.screenshot({ path, type: 'png' });
    return;
  }
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (!box) throw new Error(`${selector}: capture element is not visible`);
  await page.screenshot({
    path,
    type: 'png',
    clip: {
      x: box.x - padding,
      y: box.y - padding,
      width: box.width + padding * 2,
      height: box.height + padding * 2,
    },
  });
}

/** Wait for all images within a container to finish loading */
export async function waitForImages(
  page: Page,
  containerSelector: string = 'body',
  timeout: number = TIMEOUTS.CONTENT_VISIBLE
) {
  await page.waitForFunction(
    (selector: string) => {
      const container =
        selector === 'body' ? document.body : document.querySelector(selector);
      if (!container) return false;
      const images = container.querySelectorAll('img');
      return (
        images.length === 0 ||
        Array.from(images).every(
          img =>
            (img as HTMLImageElement).complete &&
            (img as HTMLImageElement).naturalWidth > 0
        )
      );
    },
    containerSelector,
    { timeout }
  );
}

/**
 * Full-page capture must include lazy images below the initial viewport. Force
 * those images eager only in the capture page, then require decoded pixels
 * before taking the screenshot so request failures remain meaningful.
 */
export async function prepareImagesForScreenshot(page: Page) {
  await page.locator('img[loading="lazy"]').evaluateAll(images => {
    for (const image of images) {
      if (image instanceof HTMLImageElement) image.loading = 'eager';
    }
  });
  await waitForImages(page);
}

/**
 * Reject a capture when any image on the page is incomplete. Runs at capture
 * time (and again after the capture) so a lazy image that goes incomplete
 * between preparation and the screenshot bytes fails the candidate instead
 * of shipping a half-loaded frame. Reports at most 5 offending images to
 * keep the failure message bounded.
 */
export async function assertImagesReadyForCapture(page: Page) {
  const incompleteImages = await page.evaluate(() =>
    Array.from(document.images)
      .filter(
        image =>
          !image.complete ||
          !(image instanceof HTMLImageElement) ||
          image.naturalWidth === 0
      )
      .map(image => ({
        src: image.currentSrc || image.src,
        loading: image.getAttribute('loading') ?? '',
        complete: image.complete,
        naturalWidth:
          image instanceof HTMLImageElement ? image.naturalWidth : 0,
      }))
  );

  if (incompleteImages.length > 0) {
    const samples = incompleteImages
      .slice(0, 5)
      .map(
        image =>
          `${image.src || '(no src)'} [loading=${image.loading || 'unset'}, complete=${String(image.complete)}, naturalWidth=${image.naturalWidth}]`
      );
    const extra =
      incompleteImages.length > samples.length
        ? ` (+${incompleteImages.length - samples.length} more)`
        : '';
    throw new Error(
      `Rejecting capture: ${incompleteImages.length} image(s) not fully loaded: ${samples.join('; ')}${extra}`
    );
  }
}

import { expect, type Page } from '@playwright/test';
import { CAPTURE_UNTIL_SELECTORS } from '@/lib/screenshots/artist-profiles-page-scenarios';
import {
  type CaptureBox,
  findCutContent,
  isInsideCapture,
  MUST_SHOW_SELECTORS,
  readPaintedBoxes,
} from '@/lib/screenshots/capture-content';
import { CAPTURE_PADDING } from '@/lib/screenshots/dashboard-scenarios';
import { SCREENSHOT_VIEWPORTS } from '@/lib/screenshots/registry';
import type { ScreenshotScenario } from '@/lib/screenshots/types';

export async function resolveCaptureClip(
  page: Page,
  scenario: ScreenshotScenario
): Promise<CaptureBox> {
  const { width, height } = SCREENSHOT_VIEWPORTS[scenario.viewport];
  if (scenario.captureTarget === 'locator' && scenario.captureSelector) {
    const target = page.locator(scenario.captureSelector).first();
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    if (!box) throw new Error(`${scenario.id}: nothing to crop`);
    const untilSelector = CAPTURE_UNTIL_SELECTORS[scenario.id];
    if (untilSelector) {
      const end = await page.locator(untilSelector).first().boundingBox();
      if (!end) throw new Error(`${scenario.id}: nothing to crop`);
      return { ...box, height: end.y + end.height - box.y };
    }
    const padding = CAPTURE_PADDING[scenario.id] ?? 0;
    return {
      x: box.x - padding,
      y: box.y - padding,
      width: box.width + padding * 2,
      height: box.height + padding * 2,
    };
  }
  if (scenario.cropAboveSelector) {
    const box = await page
      .locator(scenario.cropAboveSelector)
      .first()
      .boundingBox();
    if (!box) throw new Error(`${scenario.id}: crop element is not visible`);
    return { x: 0, y: 0, width, height: Math.floor(box.y) };
  }
  return { x: 0, y: 0, width, height };
}

/** A failure keeps this scenario's last committed picture. */
export async function assertCaptureContent(
  page: Page,
  scenario: ScreenshotScenario,
  clip: CaptureBox
) {
  const cropped =
    scenario.captureTarget === 'locator' || scenario.cropAboveSelector;
  if (cropped && scenario.publicExportPath) {
    expect(
      findCutContent(await page.evaluate(readPaintedBoxes), clip),
      `${scenario.id}: the crop cuts through content`
    ).toEqual([]);
  }
  for (const selector of MUST_SHOW_SELECTORS[scenario.id] ?? []) {
    const box = await page.locator(selector).first().boundingBox();
    expect(
      isInsideCapture(box, clip),
      `${scenario.id}: ${selector} is outside the picture`
    ).toBe(true);
  }
}

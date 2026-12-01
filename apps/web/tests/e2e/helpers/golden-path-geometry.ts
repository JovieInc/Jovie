import type { Page } from '@playwright/test';

/**
 * Wait until the element's rect and every ancestor's client box stop moving.
 * The composer surface uses Motion layout="size", so a draft change (for
 * example clearing a multi-line starter) tweens its height; auditing mid-tween
 * reads a fractional, clipped box that is not a layout defect. This waits for
 * the motion to finish and never relaxes the geometry assertion itself.
 */
export async function waitForStableGeometry(
  page: Page,
  selector: string,
  { frames = 12, timeout = 5_000 } = {}
): Promise<void> {
  await page.evaluate(
    ({ selector, frames, timeout }) =>
      new Promise<void>((resolve, reject) => {
        let element: Element | null = null;
        let baseline: { rect: number[]; clientHeight: number }[] = [];
        let samples = 0;
        let stableFrames = 0;
        let longestStableWindow = 0;
        let missingFrames = 0;
        let changedTreeFrames = 0;
        let movedRectFrames = 0;
        let changedClientHeightFrames = 0;
        let request: number;
        const timer = window.setTimeout(() => {
          cancelAnimationFrame(request);
          reject(
            new Error(
              `Geometry did not settle for ${selector} at ${innerWidth}×${innerHeight} within ${timeout}ms (${samples} samples, ${longestStableWindow}/${frames} consecutive stable frames, ${missingFrames} missing, ${changedTreeFrames} changed tree, ${movedRectFrames} moved rect, ${changedClientHeightFrames} changed client height)`
            )
          );
        }, timeout);

        const sample = () => {
          samples += 1;
          const current = document.querySelector(selector);
          const geometry: typeof baseline = [];
          for (let node = current; node; node = node.parentElement) {
            const rect = node.getBoundingClientRect();
            geometry.push({
              rect: [rect.left, rect.top, rect.width, rect.height],
              clientHeight: node.clientHeight,
            });
          }

          // Compare against the start of the stable window so slow drift
          // cannot accumulate across frames. A subpixel change can cross an
          // integer clientHeight boundary while the rect still stays stable.
          const sameTree =
            current === element && geometry.length === baseline.length;
          const rectsStable =
            sameTree &&
            geometry.every(({ rect }, index) =>
              rect.every(
                (value, axis) =>
                  Math.abs(value - baseline[index].rect[axis]) <= 0.5
              )
            );
          const clientHeightsStable =
            sameTree &&
            geometry.every(
              ({ clientHeight }, index) =>
                Math.abs(clientHeight - baseline[index].clientHeight) <= 1
            );

          if (current && rectsStable && clientHeightsStable) {
            stableFrames += 1;
            longestStableWindow = Math.max(longestStableWindow, stableFrames);
            if (stableFrames >= frames) {
              window.clearTimeout(timer);
              resolve();
              return;
            }
          } else {
            if (!current) missingFrames += 1;
            else if (!sameTree) changedTreeFrames += 1;
            else if (!rectsStable) movedRectFrames += 1;
            else changedClientHeightFrames += 1;
            element = current;
            baseline = geometry;
            stableFrames = 0;
          }
          request = requestAnimationFrame(sample);
        };
        request = requestAnimationFrame(sample);
      }),
    { selector, frames, timeout }
  );
}

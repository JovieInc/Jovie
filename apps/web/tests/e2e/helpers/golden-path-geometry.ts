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
        let baseline: number[] = [];
        let stableFrames = 0;
        let request: number;
        const timer = window.setTimeout(() => {
          cancelAnimationFrame(request);
          reject(
            new Error(
              `Geometry did not settle for ${selector} at ${innerWidth}×${innerHeight} within ${timeout}ms`
            )
          );
        }, timeout);

        const sample = () => {
          const current = document.querySelector(selector);
          const geometry: number[] = [];
          for (let node = current; node; node = node.parentElement) {
            const rect = node.getBoundingClientRect();
            geometry.push(
              rect.left,
              rect.top,
              rect.width,
              rect.height,
              node.clientHeight
            );
          }

          // Compare against the start of the stable window so slow drift
          // cannot accumulate across frames. Ignore subpixel rounding noise.
          if (
            current &&
            current === element &&
            geometry.length === baseline.length &&
            geometry.every(
              (value, index) => Math.abs(value - baseline[index]) <= 0.5
            )
          ) {
            stableFrames += 1;
            if (stableFrames >= frames) {
              window.clearTimeout(timer);
              resolve();
              return;
            }
          } else {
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

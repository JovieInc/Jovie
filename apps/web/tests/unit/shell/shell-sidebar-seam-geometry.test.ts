/**
 * Blocking geometry ratchet for the flat sidebar seam (JOV-17154).
 * Measures Storybook AdminOperator at desktop widths; leading edges must sit at x=20.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { describe, expect, it } from 'vitest';

const STORYBOOK_STATIC = join(process.cwd(), 'storybook-static');
const STORY_URL =
  'http://127.0.0.1:6007/iframe.html?id=organisms-unifiedsidebar--admin-operator&viewMode=story';

const VIEWPORTS = [
  { width: 1512, height: 949 },
  { width: 1100, height: 700 },
] as const;

const SEAM_X = 20;
const SEAM_TOLERANCE = 1;

async function withStaticStorybook<T>(
  run: (url: string) => Promise<T>
): Promise<T> {
  const { spawn } = await import('node:child_process');
  const server = spawn('python3', ['-m', 'http.server', '6007'], {
    cwd: STORYBOOK_STATIC,
    stdio: 'ignore',
  });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('storybook static timeout')),
      15_000
    );
    server.once('spawn', () => {
      clearTimeout(timer);
      resolve();
    });
    server.on('error', reject);
  });
  await new Promise(resolve => setTimeout(resolve, 500));
  try {
    return await run(STORY_URL);
  } finally {
    server.kill('SIGTERM');
  }
}

describe('shell sidebar seam geometry', () => {
  it('has a prebuilt Storybook static bundle', () => {
    expect(() =>
      readFileSync(join(STORYBOOK_STATIC, 'index.html'))
    ).not.toThrow();
  });

  it.each(VIEWPORTS)(
    'aligns every data-seam landmark to x=20 at %ix%i',
    async viewport => {
      await withStaticStorybook(async url => {
        const browser = await chromium.launch();
        const page = await browser.newPage({ viewport });
        await page.goto(url, {
          waitUntil: 'domcontentloaded',
          timeout: 120_000,
        });
        await page
          .getByRole('link', { name: /^Home$/ })
          .waitFor({ timeout: 120_000 });
        await page.evaluate(async () => {
          await document.fonts.ready;
        });

        const seams = await page.evaluate(() => {
          function anchorX(element: Element) {
            const rect = element.getBoundingClientRect();
            const tag = element.tagName.toLowerCase();
            if (tag === 'svg' || element.hasAttribute('data-o-glyph')) {
              return rect.x + rect.width / 2;
            }
            if (element.classList.contains('sidebar-footer-mark')) {
              return rect.x + rect.width / 2;
            }
            const paddingLeft = Number.parseFloat(
              getComputedStyle(element).paddingLeft
            );
            return rect.left + (Number.isFinite(paddingLeft) ? paddingLeft : 0);
          }

          return [...document.querySelectorAll('[data-seam]')]
            .map(element => ({
              x: anchorX(element),
              tag: element.tagName,
            }))
            .filter(entry => Number.isFinite(entry.x) && entry.x > 0);
        });

        expect(seams.length).toBeGreaterThan(3);
        for (const seam of seams) {
          expect(
            Math.abs(seam.x - SEAM_X),
            `seam ${seam.tag} at x=${seam.x}`
          ).toBeLessThanOrEqual(SEAM_TOLERANCE);
        }

        const gap = await page.evaluate(() => {
          const nav = document.querySelector('[data-testid="ov-shell-nav"]');
          const groups = document.querySelector(
            '[data-shell-sidebar-slot="groups"]'
          );
          if (!nav || !groups) return null;
          const navBottom = nav.getBoundingClientRect().bottom;
          const label = groups.querySelector('[data-seam]');
          if (!label) return null;
          return label.getBoundingClientRect().top - navBottom;
        });
        if (gap !== null) {
          expect(gap).toBeLessThanOrEqual(24);
        }

        await browser.close();
      });
    },
    180_000
  );
});

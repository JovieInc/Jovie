import type { Page } from '@playwright/test';

/**
 * Homepage copy line limits (Tim, 2026-11-29: "homepage h1 and h2 should be
 * restirceted to 2 lines. h3 3 lines. eyebrwos if we use em 1 line ... generally
 * concise copy wins."). Measured on rendered line boxes, not characters, so a
 * type or width change that adds a line fails the same as longer copy.
 */
export const HOMEPAGE_LINE_LIMITS = {
  h1: 2,
  h2: 2,
  h3: 3,
  eyebrow: 1,
} as const;

export type LineLimitedRole = keyof typeof HOMEPAGE_LINE_LIMITS;

/** An eyebrow is any label marked `data-eyebrow` (chapter rules use it). */
export const EYEBROW_SELECTOR = '[data-eyebrow]';

export interface MeasuredLines {
  readonly role: LineLimitedRole;
  readonly text: string;
  readonly lines: number;
  readonly limit: number;
}

/**
 * Count the rendered lines of every h1, h2, h3 and eyebrow under `root`.
 * Lines are the distinct rows of the text's client rects: a row starts when a
 * glyph run sits more than half a line below the previous row's top.
 */
export async function measureLineLimits(
  page: Page,
  root = 'main'
): Promise<MeasuredLines[]> {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  return page.evaluate(
    ({ root, limits, eyebrow }) => {
      const scope = document.querySelector(root) ?? document.body;
      const roleOf = (element: Element): keyof typeof limits =>
        element.matches(eyebrow)
          ? 'eyebrow'
          : (element.tagName.toLowerCase() as 'h1' | 'h2' | 'h3');
      const results: {
        role: keyof typeof limits;
        text: string;
        lines: number;
        limit: number;
      }[] = [];
      for (const element of scope.querySelectorAll(`h1, h2, h3, ${eyebrow}`)) {
        const style = getComputedStyle(element);
        const box = element.getBoundingClientRect();
        // Visually hidden or collapsed text paints no lines.
        if (style.display === 'none' || box.width <= 1 || box.height <= 1) {
          continue;
        }
        const lineHeight =
          Number.parseFloat(style.lineHeight) ||
          Number.parseFloat(style.fontSize) * 1.2;
        const tops: number[] = [];
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (!node.textContent?.trim()) continue;
          const parent = node.parentElement;
          if (parent && getComputedStyle(parent).display === 'none') continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          for (const rect of range.getClientRects()) {
            if (rect.width < 1 || rect.height < 1) continue;
            tops.push(rect.top);
          }
        }
        tops.sort((a, b) => a - b);
        let lines = 0;
        let rowTop = Number.NEGATIVE_INFINITY;
        for (const top of tops) {
          if (top - rowTop > lineHeight / 2) {
            lines += 1;
            rowTop = top;
          }
        }
        if (lines === 0) continue;
        const role = roleOf(element);
        results.push({
          role,
          text: (element.textContent ?? '').replace(/\s+/g, ' ').trim(),
          lines,
          limit: limits[role],
        });
      }
      return results;
    },
    { root, limits: HOMEPAGE_LINE_LIMITS, eyebrow: EYEBROW_SELECTOR }
  );
}

/** The measured items that run past their limit. */
export function overLimit(
  measured: readonly MeasuredLines[]
): readonly MeasuredLines[] {
  return measured.filter(item => item.lines > item.limit);
}

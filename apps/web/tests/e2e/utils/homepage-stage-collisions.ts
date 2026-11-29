import type { Page } from '@playwright/test';

/**
 * The homepage product stages carry `data-dom-certification='ignore'`, so the
 * route DOM detectors skip them (outside audit V02, 2026-11-29). This is the
 * rendered check that covers them instead: no stage image may paint over the
 * copy beside it (audit F02 was an annotation crossing a paragraph), and no
 * headline may be clipped (audit F01 was a hero line cut off at 320px).
 */
export interface StageCollision {
  readonly section: string;
  readonly text: string;
  readonly overlap: number;
}

export interface ClippedHeading {
  readonly text: string;
  readonly overflowX: number;
  readonly overflowY: number;
}

export interface StageReport {
  readonly collisions: readonly StageCollision[];
  readonly clipped: readonly ClippedHeading[];
  readonly stages: number;
}

/** Copy blocks a stage must never cover. */
export const STAGE_COPY_SELECTOR = [
  'h1',
  'h2',
  'h3',
  'p',
  'dt',
  'dd',
  'li',
  '.hv3-ctas a',
].join(', ');

export async function measureStageCollisions(page: Page): Promise<StageReport> {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  return page.evaluate(copySelector => {
    type Rect = { left: number; top: number; right: number; bottom: number };
    const intersect = (a: Rect, b: Rect): Rect | null => {
      const left = Math.max(a.left, b.left);
      const top = Math.max(a.top, b.top);
      const right = Math.min(a.right, b.right);
      const bottom = Math.min(a.bottom, b.bottom);
      return right > left && bottom > top ? { left, top, right, bottom } : null;
    };
    const area = (r: Rect) => (r.right - r.left) * (r.bottom - r.top);
    const textRects = (element: Element): Rect[] => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return Array.from(range.getClientRects()).filter(
        rect => rect.width >= 1 && rect.height >= 1
      );
    };

    const collisions: {
      section: string;
      text: string;
      overlap: number;
    }[] = [];
    const sections = Array.from(document.querySelectorAll('main section'));
    let stages = 0;
    for (const section of sections) {
      const clip = section.getBoundingClientRect();
      const images = Array.from(
        section.querySelectorAll('[data-dom-certification="ignore"] img')
      )
        .map(image => intersect(image.getBoundingClientRect(), clip))
        .filter((rect): rect is Rect => rect !== null);
      stages += images.length > 0 ? 1 : 0;
      for (const copy of section.querySelectorAll(copySelector)) {
        if (copy.closest('[data-dom-certification="ignore"]')) continue;
        if (getComputedStyle(copy).visibility === 'hidden') continue;
        let overlap = 0;
        for (const rect of textRects(copy)) {
          for (const image of images) {
            const hit = intersect(rect, image);
            if (hit) overlap += area(hit);
          }
        }
        if (overlap > 4) {
          collisions.push({
            section: section.getAttribute('data-pen-section') ?? section.id,
            text: (copy.textContent ?? '').replace(/\s+/g, ' ').trim(),
            overlap: Math.round(overlap),
          });
        }
      }
    }

    const clipped = Array.from(document.querySelectorAll('main h1, main h2'))
      .map(heading => ({
        text: (heading.textContent ?? '').replace(/\s+/g, ' ').trim(),
        // Past its own box, or a glyph run past the page's edge.
        overflowX: Math.max(
          heading.scrollWidth - heading.clientWidth,
          ...textRects(heading).map(rect =>
            Math.max(
              rect.right - document.documentElement.clientWidth,
              -rect.left
            )
          )
        ),
        overflowY: heading.scrollHeight - heading.clientHeight,
        style: getComputedStyle(heading),
      }))
      .filter(
        heading =>
          heading.style.textOverflow === 'ellipsis' ||
          heading.overflowX > 1 ||
          (heading.style.overflowY !== 'visible' && heading.overflowY > 1)
      )
      .map(({ text, overflowX, overflowY }) => ({
        text,
        overflowX,
        overflowY,
      }));

    return { collisions, clipped, stages };
  }, STAGE_COPY_SELECTOR);
}

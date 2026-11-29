/**
 * Empty layout gaps in app views.
 *
 * A dead band is a horizontal strip inside a view where nothing visible
 * renders: no text, media, control or list row. Hidden elements that still
 * hold their box (visibility: hidden, opacity 0) do not count as content,
 * so a reserved slot for a banner that isn't showing reads as a dead band.
 *
 * The releases view once kept a hidden import banner's slot open for every
 * artist, which left a blank band of about 70px between the toolbar and the
 * first release row (2026-11-29). Pixel diffs and DOM checks both passed it,
 * because the slot was a real element and the pixels matched the baseline.
 *
 * `findDeadBands` is pure so the eval cases in
 * `tests/unit/e2e-utils/layout-dead-band.test.ts` can pin known failures.
 * Space below the last content is not a dead band: a short list ends early.
 */

import type { Page } from '@playwright/test';

export interface VerticalSpan {
  readonly top: number;
  readonly bottom: number;
}

export interface DeadBand {
  readonly from: number;
  readonly to: number;
  readonly size: number;
  /** 'leading' sits between the frame top and the first content. */
  readonly kind: 'leading' | 'interior';
}

/** Largest empty strip, in CSS px, allowed in an app list view. */
export const APP_VIEW_DEAD_BAND_LIMIT_PX = 32;

export function findDeadBands(
  spans: readonly VerticalSpan[],
  frame: VerticalSpan,
  limitPx: number
): DeadBand[] {
  const inFrame = spans
    .map(span => ({
      top: Math.max(span.top, frame.top),
      bottom: Math.min(span.bottom, frame.bottom),
    }))
    .filter(span => span.bottom > span.top)
    .sort((a, b) => a.top - b.top);
  if (inFrame.length === 0) return [];

  const bands: DeadBand[] = [];
  const push = (from: number, to: number, kind: DeadBand['kind']) => {
    const size = to - from;
    if (size > limitPx) bands.push({ from, to, size, kind });
  };

  push(frame.top, inFrame[0].top, 'leading');
  let reach = inFrame[0].bottom;
  for (const span of inFrame.slice(1)) {
    if (span.top > reach) push(reach, span.top, 'interior');
    reach = Math.max(reach, span.bottom);
  }
  return bands;
}

const CONTENT_SELECTOR =
  'h1,h2,h3,h4,h5,h6,p,li,a,button,input,textarea,select,img,svg,video,picture,canvas,span,label,td,th,[role="progressbar"]';

/**
 * Reads the visible content spans inside `rootSelector` and the root's own
 * box, in viewport coordinates.
 */
export async function readContentSpans(
  page: Page,
  rootSelector: string
): Promise<{ frame: VerticalSpan; spans: VerticalSpan[] }> {
  return page.evaluate(
    ({ root, content }) => {
      const host = document.querySelector<HTMLElement>(root);
      if (!host) throw new Error(`dead-band root not found: ${root}`);
      const box = host.getBoundingClientRect();
      const ownText = (el: Element) =>
        [...el.childNodes].some(
          node =>
            node.nodeType === Node.TEXT_NODE &&
            (node.textContent ?? '').trim() !== ''
        );
      const spans: { top: number; bottom: number }[] = [];
      for (const el of host.querySelectorAll(content)) {
        if (el.tagName.toLowerCase() !== 'svg' && el.closest('svg')) continue;
        if (
          !el.checkVisibility({
            opacityProperty: true,
            visibilityProperty: true,
          })
        )
          continue;
        const tag = el.tagName.toLowerCase();
        if ((tag === 'span' || tag === 'label') && !ownText(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.height < 4 || r.width < 4) continue;
        spans.push({ top: r.top, bottom: r.bottom });
      }
      return { frame: { top: box.top, bottom: box.bottom }, spans };
    },
    { root: rootSelector, content: CONTENT_SELECTOR }
  );
}

export async function measureDeadBands(
  page: Page,
  rootSelector: string,
  limitPx: number = APP_VIEW_DEAD_BAND_LIMIT_PX
): Promise<DeadBand[]> {
  const { frame, spans } = await readContentSpans(page, rootSelector);
  return findDeadBands(spans, frame, limitPx);
}

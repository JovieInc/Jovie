/**
 * Capture-time facts for product shots (media standard checks C3 and C9).
 *
 * `scanDevChrome` and `scanCaptureFacts` run inside the page via
 * `page.evaluate`, so they read the `document` and `window` globals and use
 * only loops and expressions: no nested helper functions, because a bundler
 * helper injected around a nested function is undefined in the page.
 * Tests stub the globals; see capture-facts.test.ts.
 */
import type { Page } from '@playwright/test';

/**
 * Dev-only chrome that must not exist in a shot. Presence in the DOM fails,
 * hidden or not: a production build (`next start`) renders none of it, so a
 * hit means the capture ran against a dev server.
 */
export const DEV_CHROME_SELECTORS = [
  'nextjs-portal',
  '[data-nextjs-toast]',
  '[data-nextjs-dialog-overlay]',
  '[data-nextjs-dev-tools-button]',
  '[data-nextjs-dev-tools-indicator]',
  '[data-nextjs-dev-overlay]',
  '[data-nextjs-build-indicator]',
  '[data-next-badge-root]',
  '[data-next-mark]',
  '#nextjs-dev-tools-menu',
  '#nextjs__container_errors_label',
  '#__next-build-watcher',
  '[data-sonner-toaster] > *',
  '[data-sonner-toast]',
  '[data-testid="dev-toolbar"]',
  '.tsqd-parent-container',
  '#vercel-toolbar',
] as const;

export interface ScanArgs {
  readonly selectors: readonly string[];
  readonly clip: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
}

export interface DevChromeScan {
  readonly hits: string[];
  readonly developmentBuild: boolean;
}

/** Runs in the page. Lists every dev-chrome selector that matches. */
export function scanDevChrome(args: ScanArgs): DevChromeScan {
  const hits: string[] = [];
  for (const selector of args.selectors) {
    if (document.querySelector(selector)) hits.push(selector);
  }
  const data: { buildId?: string } | undefined = Reflect.get(
    window,
    '__NEXT_DATA__'
  );
  return { hits, developmentBuild: data?.buildId === 'development' };
}

export interface CaptureFacts {
  /** Smallest computed font-size, CSS px, of visible text inside the crop. */
  readonly minTextPx: number | null;
  /** Selectors of text elements cut off inside the crop. */
  readonly truncated: string[];
  /** Artwork slots in the crop that show a placeholder or a broken image. */
  readonly emptyArt: string[];
  /** Artwork slot boxes, CSS px relative to the crop, for pixel analysis. */
  readonly artSlots: { x: number; y: number; w: number; h: number }[];
}

/** Runs in the page. Reads text size and truncation inside `args.clip`. */
export function scanCaptureFacts(args: ScanArgs): CaptureFacts {
  const clip = args.clip;
  const truncated: string[] = [];
  let minTextPx: number | null = null;
  const all = document.querySelectorAll('body *');
  for (const el of Array.from(all)) {
    const node = el as HTMLElement;
    const rect = node.getBoundingClientRect();
    const left = rect.left + window.scrollX;
    const top = rect.top + window.scrollY;
    if (
      rect.width < 1 ||
      rect.height < 1 ||
      left >= clip.x + clip.width ||
      left + rect.width <= clip.x ||
      top >= clip.y + clip.height ||
      top + rect.height <= clip.y
    ) {
      continue;
    }
    const style = window.getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    // Tailwind's sr-only box is one pixel with an empty paint clip.
    if (
      rect.width === 1 &&
      rect.height === 1 &&
      style.clipPath === 'inset(50%)'
    ) {
      continue;
    }
    let ownText = false;
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === 3 && (child.textContent ?? '').trim() !== '') {
        ownText = true;
      }
    }
    if (!ownText) continue;
    const size = Number.parseFloat(style.fontSize);
    if (Number.isFinite(size) && (minTextPx === null || size < minTextPx)) {
      minTextPx = size;
    }
    if (node.closest('[data-capture-truncation-ok]')) continue;
    const clipsX =
      style.textOverflow === 'ellipsis' || style.overflowX !== 'visible';
    const lineClamp =
      style.getPropertyValue('-webkit-line-clamp') ||
      String(Reflect.get(style, 'webkitLineClamp') ?? '');
    const clamped = lineClamp !== '' && lineClamp !== 'none';
    if (
      (clipsX && node.scrollWidth > node.clientWidth + 1) ||
      (clamped && node.scrollHeight > node.clientHeight + 1)
    ) {
      const testId = node.getAttribute('data-testid');
      truncated.push(
        testId
          ? `[data-testid="${testId}"]`
          : node.tagName.toLowerCase() +
              ': ' +
              (node.textContent ?? '').trim().slice(0, 40)
      );
    }
  }
  const emptyArt: string[] = [];
  const artSlots: { x: number; y: number; w: number; h: number }[] = [];
  const frames = document.querySelectorAll('[data-artwork-frame]');
  for (const frame of Array.from(frames)) {
    const rect = (frame as HTMLElement).getBoundingClientRect();
    const left = rect.left + window.scrollX;
    const top = rect.top + window.scrollY;
    if (
      rect.width < 1 ||
      rect.height < 1 ||
      left >= clip.x + clip.width ||
      left + rect.width <= clip.x ||
      top >= clip.y + clip.height ||
      top + rect.height <= clip.y
    ) {
      continue;
    }
    artSlots.push({
      x: left - clip.x,
      y: top - clip.y,
      w: rect.width,
      h: rect.height,
    });
    const label = 'artwork-slot@' + Math.round(left) + ',' + Math.round(top);
    if (frame.querySelector('[data-artwork-fallback]')) {
      emptyArt.push(label + ' placeholder');
    }
    for (const img of Array.from(frame.querySelectorAll('img'))) {
      const el = img as HTMLImageElement;
      if (!el.getAttribute('src') || (el.complete && el.naturalWidth === 0)) {
        emptyArt.push(label + ' broken-image');
      }
    }
  }
  return { minTextPx, truncated, emptyArt, artSlots };
}

/** Fails the capture when dev chrome exists on a page that is being shot. */
export function devChromeFailure(
  id: string,
  scan: DevChromeScan
): string | null {
  const problems: string[] = [];
  if (scan.developmentBuild) problems.push('development build id');
  problems.push(...scan.hits);
  return problems.length === 0
    ? null
    : `${id}: dev chrome in the page, capture against a production build: ${problems.join(', ')}`;
}

export async function assertNoDevChrome(
  page: Page,
  id: string,
  clip: ScanArgs['clip']
) {
  const scan = await page.evaluate(scanDevChrome, {
    selectors: DEV_CHROME_SELECTORS,
    clip,
  });
  const failure = devChromeFailure(id, scan);
  if (failure) throw new Error(failure);
}

export async function readCaptureFacts(
  page: Page,
  id: string,
  clip: ScanArgs['clip']
): Promise<CaptureFacts> {
  const facts = await page.evaluate(scanCaptureFacts, {
    selectors: [],
    clip,
  });
  if (facts.truncated.length > 0) {
    throw new Error(
      `${id}: text is truncated inside the crop (${facts.truncated.join('; ')}). Widen the crop or fix the layout; tag a deliberate case with data-capture-truncation-ok.`
    );
  }
  if (facts.emptyArt.length > 0) {
    throw new Error(
      `${id}: empty album art inside the crop (${facts.emptyArt.join('; ')}). Product shots show real artwork, never a placeholder, blank square or broken image.`
    );
  }
  return facts;
}

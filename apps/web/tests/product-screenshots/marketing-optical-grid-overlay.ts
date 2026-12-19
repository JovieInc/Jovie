import { expect, type Page } from '@playwright/test';

/**
 * TIM-206 column-to-overlay parity.
 *
 * The audit overlay is measurement scaffolding and is deliberately absent from
 * the shipped marketing markup, so nothing in a rendered route proves that the
 * overlay guides still sit on the computed grid columns. This mounts the
 * overlay against the same computed column starts and ends, measures it, and
 * removes it again — the dimension stays asserted without shipping bytes.
 */
export type OverlayParityViewport = {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly columns: number;
};

export const OVERLAY_PARITY_VIEWPORTS: readonly OverlayParityViewport[] = [
  { id: 'mobile', width: 390, height: 844, columns: 4 },
  { id: 'desktop', width: 1440, height: 900, columns: 12 },
];

export async function mountTestOnlyMarketingGridOverlay(
  page: Page,
  expectedColumns?: number
) {
  return page.evaluate(expected => {
    const roots = document.querySelectorAll<HTMLElement>(
      '[data-marketing-grid]'
    );
    if (roots.length === 0) return { mounted: false, columns: null };
    if (roots.length !== 1)
      throw new Error('Expected one marketing optical grid');
    const grid = roots[0];
    if (!grid) throw new Error('Marketing optical grid was not found');

    const style = getComputedStyle(grid);
    const tracks = style.gridTemplateColumns
      .split(' ')
      .map(value => Number.parseFloat(value))
      .filter(value => Number.isFinite(value) && value > 0);
    const configuredColumns = Number(
      style.getPropertyValue('--marketing-grid-columns')
    );
    if (
      tracks.length === 0 ||
      !Number.isInteger(configuredColumns) ||
      configuredColumns !== tracks.length
    ) {
      throw new Error('Marketing optical grid has no valid resolved columns');
    }
    if (expected !== undefined && tracks.length !== expected) {
      throw new Error(
        `Expected ${expected} resolved columns, read ${tracks.length}`
      );
    }
    if (
      grid.querySelector(':scope > [data-marketing-grid-overlay]') ||
      grid.querySelector(
        ':scope > template[data-marketing-grid-overlay-template]'
      )
    ) {
      return { mounted: false, columns: tracks.length };
    }

    const overlay = document.createElement('div');
    overlay.className = 'marketing-optical-grid__overlay';
    overlay.setAttribute('data-marketing-grid-overlay', 'true');
    overlay.setAttribute('data-marketing-grid-test-overlay', 'true');
    overlay.setAttribute('data-audit-only', 'true');
    overlay.setAttribute('aria-hidden', 'true');
    for (let column = 1; column <= tracks.length; column += 1) {
      const span = document.createElement('span');
      span.setAttribute('data-marketing-grid-column', String(column));
      overlay.append(span);
    }
    grid.append(overlay);
    return { mounted: true, columns: tracks.length };
  }, expectedColumns);
}

export async function removeTestOnlyMarketingGridOverlay(page: Page) {
  await page.evaluate(() => {
    document
      .querySelectorAll('[data-marketing-grid-test-overlay="true"]')
      .forEach(overlay => overlay.remove());
  });
}

type ParityReading =
  | { error: string }
  | {
      columns: number;
      overlayColumns: number;
      maxStartDriftPx: number;
      maxEndDriftPx: number;
    };

export async function assertOverlayColumnParity(
  page: Page,
  route: string,
  viewport: OverlayParityViewport
) {
  await page.setViewportSize({
    width: viewport.width,
    height: viewport.height,
  });
  await page.goto(route);

  const mount = await mountTestOnlyMarketingGridOverlay(page, viewport.columns);
  if (!mount.mounted)
    throw new Error('Could not mount the test-only marketing grid overlay');

  let reading: ParityReading;
  try {
    reading = await page.evaluate<ParityReading>(async columns => {
      const grid = document.querySelector<HTMLElement>('[data-marketing-grid]');
      if (!grid) return { error: 'no marketing optical grid on route' };
      await document.fonts.ready;

      const style = getComputedStyle(grid);
      const tracks = style.gridTemplateColumns
        .split(' ')
        .map(value => Number.parseFloat(value))
        .filter(value => Number.isFinite(value) && value > 0);
      const gap = Number.parseFloat(style.columnGap) || 0;
      if (tracks.length !== columns) {
        return {
          error: `expected ${columns} resolved tracks, read ${tracks.length}`,
        };
      }

      const box = grid.getBoundingClientRect();
      const contentX =
        box.x +
        Number.parseFloat(style.borderLeftWidth || '0') +
        Number.parseFloat(style.paddingLeft || '0');
      const starts = tracks.map((_, index) => {
        let start = contentX;
        for (let step = 0; step < index; step += 1) {
          start += (tracks[step] ?? 0) + gap;
        }
        return start;
      });
      const ends = starts.map((start, index) => start + (tracks[index] ?? 0));

      const overlay = grid.querySelector<HTMLElement>(
        ':scope > [data-marketing-grid-test-overlay="true"]'
      );
      if (!overlay) return { error: 'test-only grid overlay was not mounted' };

      const mounted = [...overlay.children]
        .filter(column => column.getClientRects().length > 0)
        .map(column => column.getBoundingClientRect());

      let maxStartDriftPx = 0;
      let maxEndDriftPx = 0;
      mounted.forEach((rect, index) => {
        maxStartDriftPx = Math.max(
          maxStartDriftPx,
          Math.abs(rect.x - (starts[index] ?? Number.NaN))
        );
        maxEndDriftPx = Math.max(
          maxEndDriftPx,
          Math.abs(rect.x + rect.width - (ends[index] ?? Number.NaN))
        );
      });

      return {
        columns,
        overlayColumns: mounted.length,
        maxStartDriftPx,
        maxEndDriftPx,
      };
    }, viewport.columns);
  } finally {
    await removeTestOnlyMarketingGridOverlay(page);
  }

  if ('error' in reading) throw new Error(reading.error);
  expect(reading.columns).toBe(viewport.columns);
  expect(reading.overlayColumns).toBe(viewport.columns);
  expect(reading.maxStartDriftPx).toBeLessThanOrEqual(0.5);
  expect(reading.maxEndDriftPx).toBeLessThanOrEqual(0.5);
  await expect(
    page.locator('[data-marketing-grid-test-overlay="true"]')
  ).toHaveCount(0);
}

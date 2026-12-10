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

type ParityReading =
  | { error: string }
  | {
      columns: number;
      overlayColumns: number;
      maxStartDriftPx: number;
      maxEndDriftPx: number;
      stillMounted: boolean;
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

  const reading = await page.evaluate<ParityReading>(async columns => {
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

    const overlay = document.createElement('div');
    overlay.className = 'marketing-optical-grid__overlay';
    overlay.setAttribute('data-marketing-grid-overlay', 'true');
    overlay.setAttribute('data-audit-only', 'true');
    overlay.setAttribute('aria-hidden', 'true');
    for (let column = 1; column <= columns; column += 1) {
      const span = document.createElement('span');
      span.setAttribute('data-marketing-grid-column', String(column));
      overlay.append(span);
    }
    grid.append(overlay);

    const mounted = [...overlay.children]
      .filter(column => column.getClientRects().length > 0)
      .map(column => column.getBoundingClientRect());
    overlay.remove();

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
      stillMounted: overlay.isConnected,
    };
  }, viewport.columns);

  if ('error' in reading) throw new Error(reading.error);
  expect(reading.columns).toBe(viewport.columns);
  expect(reading.overlayColumns).toBe(viewport.columns);
  expect(reading.maxStartDriftPx).toBeLessThanOrEqual(0.5);
  expect(reading.maxEndDriftPx).toBeLessThanOrEqual(0.5);
  expect(reading.stillMounted).toBe(false);
}

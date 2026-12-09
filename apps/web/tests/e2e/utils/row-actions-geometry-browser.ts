import type { Locator, Page } from '@playwright/test';
import type { GridGeometrySnapshot } from './row-actions-geometry-assertions';

export async function settleGrid(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<void>(resolve => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
  });
}

export async function readGridGeometry(
  row: Locator,
  selectors: {
    slot: string;
    control: string;
    anchor: string;
    columnMarkers?: readonly { selector: string; name: string }[];
  }
) {
  return row.evaluate((element: HTMLTableRowElement, selectors) => {
    const readRect = (node: Element) => {
      const { x, width, right } = node.getBoundingClientRect();
      return { x, width, right };
    };
    const table = element.closest('table');
    const headers = table?.tHead?.rows[table.tHead.rows.length - 1]?.cells;
    const cells = Array.from(element.cells, (cell, index) => ({
      name:
        headers?.[index]?.textContent?.trim() ||
        selectors.columnMarkers?.find(marker =>
          cell.querySelector(marker.selector)
        )?.name ||
        `Column ${index + 1}`,
      rect: readRect(cell),
    }));
    const rowHeight = element.getBoundingClientRect().height;
    const rowMode = table?.getAttribute('data-table-row-mode') ?? null;
    const slot = element.querySelector(selectors.slot);
    const control = slot?.querySelector(selectors.control);
    const anchor = slot?.querySelector(selectors.anchor);
    const cell = slot?.closest('td');
    if (!slot || !control || !anchor || !cell) {
      return { rowMode, rowHeight, cells, snapshot: null, cellIndex: -1 };
    }
    const snapshot: GridGeometrySnapshot = {
      rowHeight,
      expectedRowHeight: Number.parseFloat(
        getComputedStyle(element).getPropertyValue('--table-row-height')
      ),
      cells,
      slot: readRect(slot),
      control: readRect(control),
      anchor: readRect(anchor),
    };
    return { rowMode, rowHeight, cells, snapshot, cellIndex: cell.cellIndex };
  }, selectors);
}

export async function readGridFocus(row: Locator) {
  return row.evaluate((element: HTMLTableRowElement) => {
    const focused = document.activeElement;
    if (!(focused instanceof HTMLElement) || focused === document.body) {
      return null;
    }
    const cell = focused.closest('td');
    const inRow = element.contains(focused);
    const cellIndex = inRow ? (cell?.cellIndex ?? -1) : -1;
    const { x, y, width, height } = focused.getBoundingClientRect();
    const hit = document.elementFromPoint(x + width / 2, y + height / 2);
    const painted = focused.checkVisibility({
      opacityProperty: true,
      visibilityProperty: true,
    });
    const centerIsUnobscured = focused.contains(hit);
    const label =
      focused.dataset.testid ||
      focused.getAttribute('aria-label') ||
      focused.textContent?.trim().slice(0, 80) ||
      focused.localName;
    return {
      cellIndex,
      inRow,
      inActionsMenu: Boolean(
        focused.closest('[data-slot="common-dropdown-content"]')
      ),
      key: `${cellIndex + 1}/${focused.localName}:${label}`,
      visible: width > 0 && height > 0 && painted && centerIsUnobscured,
      painted,
      centerIsUnobscured,
      rect: { x, y, width, height },
    };
  });
}

export async function tabAcrossGridRow(page: Page, row: Locator) {
  const start = await row.evaluate((element: HTMLTableRowElement) => {
    if (element.hasAttribute('tabindex')) {
      element.focus({ preventScroll: true });
      return document.activeElement === element;
    }
    const firstStop = Array.from(
      element.querySelectorAll<HTMLElement>(
        'a[href], button, input, select, textarea, [tabindex], [contenteditable]'
      )
    ).find(
      node =>
        node.tabIndex >= 0 &&
        !node.matches(':disabled') &&
        node.checkVisibility({ visibilityProperty: true })
    );
    firstStop?.focus();
    return firstStop === document.activeElement ? 'first-stop' : null;
  });
  if (start === 'first-stop') await page.keyboard.press('Shift+Tab');
  const stops: NonNullable<Awaited<ReturnType<typeof readGridFocus>>>[] = [];
  if (!start) return { stops, exitedRow: true };
  for (let index = 0; index < 40; index++) {
    await page.keyboard.press('Tab');
    await settleGrid(page);
    const focus = await readGridFocus(row);
    if (!focus?.inRow) return { stops, exitedRow: true };
    stops.push(focus);
  }
  return { stops, exitedRow: false };
}

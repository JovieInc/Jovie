import { expect, type Locator } from '@playwright/test';

const tolerance = 1;

async function measureRows(rows: Locator) {
  return rows.evaluateAll(elements =>
    elements.flatMap((row, index) => {
      const bounds = row.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return [];

      const center = bounds.top + bounds.height / 2;
      const cells = [...row.querySelectorAll('td, [data-app-table-cell]')];
      const hosts = [...row.querySelectorAll('[data-table-cell-content]')];
      const contents = new Set<Element>(
        row.querySelectorAll(
          '[data-app-table-cell]:not([data-app-table-cell="content"])'
        )
      );
      for (const host of hosts) {
        if (!host.querySelector('[data-app-table-cell]')) {
          for (const child of host.children) contents.add(child);
        }
      }

      const deviations: number[] = [];
      const numeric: string[] = [];
      for (const element of contents) {
        const label =
          element.querySelector('[data-app-table-label]') ?? element;
        const box = label.getBoundingClientRect();
        if (!box.width || !box.height) continue;
        deviations.push(box.top + box.height / 2 - center);
        if (element.getAttribute('data-app-table-cell') === 'numeric') {
          const style = getComputedStyle(label);
          if (
            style.textAlign !== 'right' ||
            !style.fontVariantNumeric.includes('tabular-nums')
          ) {
            numeric.push(label.textContent ?? '');
          }
        }
      }

      return [
        {
          index,
          height: bounds.height,
          deviations,
          numeric,
          cells: cells.map(cell => {
            const { x, width } = cell.getBoundingClientRect();
            return { x, width };
          }),
        },
      ];
    })
  );
}

/** Check painted cell centers and hover geometry in CSS pixels. */
export async function assertRowAlignment(
  rows: Locator,
  expectedHeight: number
) {
  await expect(rows.first()).toBeVisible();
  const assertGeometry = (
    snapshots: Awaited<ReturnType<typeof measureRows>>
  ) => {
    expect(snapshots.length).toBeGreaterThan(0);
    for (const { index, height, deviations, numeric } of snapshots) {
      expect(
        Math.abs(height - expectedHeight),
        `row ${index} height`
      ).toBeLessThanOrEqual(tolerance);
      expect(deviations.length, `row ${index} measured cells`).toBeGreaterThan(
        0
      );
      expect(
        deviations.filter(delta => Math.abs(delta) > tolerance),
        `row ${index} cell center deviations`
      ).toEqual([]);
      expect(numeric, `row ${index} numeric alignment`).toEqual([]);
    }
  };

  const before = await measureRows(rows);
  assertGeometry(before);
  await rows.first().hover();
  const after = await measureRows(rows);
  assertGeometry(after);
  const initial = before[0];
  const hovered = after[0];
  if (!initial || !hovered) throw new Error('Missing hover row geometry');
  expect(Math.abs(initial.height - hovered.height)).toBeLessThanOrEqual(
    tolerance
  );
  expect(hovered.cells).toHaveLength(initial.cells.length);
  for (const [index, cell] of initial.cells.entries()) {
    const hoveredCell = hovered.cells[index];
    if (!hoveredCell) throw new Error(`Missing hover cell ${index}`);
    expect(Math.abs(cell.x - hoveredCell.x)).toBeLessThanOrEqual(tolerance);
    expect(Math.abs(cell.width - hoveredCell.width)).toBeLessThanOrEqual(
      tolerance
    );
  }
}

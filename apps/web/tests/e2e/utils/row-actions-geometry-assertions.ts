export type HorizontalRect = { x: number; width: number; right: number };

export type GridGeometrySnapshot = {
  rowHeight: number;
  expectedRowHeight: number;
  cells: { name: string; rect: HorizontalRect }[];
  slot: HorizontalRect;
  control: HorizontalRect;
  anchor: HorizontalRect;
};

export const GRID_GEOMETRY_TOLERANCE_PX = 0.5;

type HorizontalDelta = { x: number; width: number };
type EdgeDelta = { left: number; right: number };
type SnapshotDeltas = {
  rowHeight: number;
  controlVsSlot: EdgeDelta;
  controlVsTargetCell: EdgeDelta | null;
  anchorVsSlot: EdgeDelta;
};

type GridGeometryDeltas = {
  before: SnapshotDeltas;
  after: SnapshotDeltas;
  cells: {
    index: number;
    beforeName: string | null;
    afterName: string | null;
    change: HorizontalDelta | null;
  }[];
  slot: HorizontalDelta;
  control: HorizontalDelta & { right: number };
  anchorRight: number;
  triggerWidth: number;
};

function horizontalDelta(
  before: HorizontalRect,
  after: HorizontalRect
): HorizontalDelta {
  return { x: after.x - before.x, width: after.width - before.width };
}

function containmentDelta(
  control: HorizontalRect,
  bounds: HorizontalRect
): EdgeDelta {
  return { left: control.x - bounds.x, right: control.right - bounds.right };
}

function signedPx(delta: number): string {
  return `${delta >= 0 ? '+' : ''}${delta} px`;
}

export function compareGridGeometry(
  before: GridGeometrySnapshot,
  after: GridGeometrySnapshot,
  targetCellIndex: number
): { failures: string[]; deltas: GridGeometryDeltas } {
  const failures: string[] = [];
  const tolerance = GRID_GEOMETRY_TOLERANCE_PX;
  const check = (label: string, delta: number, passes: boolean) => {
    if (!Number.isFinite(delta) || !passes) {
      failures.push(`${label} (delta ${signedPx(delta)})`);
    }
  };
  const stable = (label: string, delta: number) => {
    check(label, delta, Math.abs(delta) <= tolerance);
  };
  const contained = (label: string, delta: EdgeDelta) => {
    check(
      `${label}: left edge is outside`,
      delta.left,
      delta.left >= -tolerance
    );
    check(
      `${label}: right edge is outside`,
      delta.right,
      delta.right <= tolerance
    );
  };

  const compareSnapshot = (
    phase: 'before' | 'after',
    snapshot: GridGeometrySnapshot
  ): SnapshotDeltas => {
    const rowHeight = snapshot.rowHeight - snapshot.expectedRowHeight;
    stable(
      `${phase} row height does not match the resolved table row height (${snapshot.expectedRowHeight} px)`,
      rowHeight
    );

    const target = snapshot.cells[targetCellIndex];
    const label = `${phase} cell "${target?.name ?? targetCellIndex + 1}"`;
    const controlVsSlot = containmentDelta(snapshot.control, snapshot.slot);
    const anchorVsSlot = containmentDelta(snapshot.anchor, snapshot.slot);
    contained(`${label} control vs. slot`, controlVsSlot);
    contained(`${label} anchor vs. slot`, anchorVsSlot);
    if (!target) {
      failures.push(
        `${phase} is missing target cell at index ${targetCellIndex}`
      );
      return {
        rowHeight,
        controlVsSlot,
        controlVsTargetCell: null,
        anchorVsSlot,
      };
    }

    const controlVsTargetCell = containmentDelta(snapshot.control, target.rect);
    contained(`${label} control vs. cell`, controlVsTargetCell);
    for (const [part, rect] of [
      ['anchor', snapshot.anchor],
      ['control', snapshot.control],
      ['slot', snapshot.slot],
    ] as const) {
      check(
        `${label} ${part} has no visible width`,
        rect.width,
        rect.width > 0
      );
    }
    return { rowHeight, controlVsSlot, controlVsTargetCell, anchorVsSlot };
  };

  const cells: GridGeometryDeltas['cells'] = [];
  const cellCount = Math.max(before.cells.length, after.cells.length);
  for (let index = 0; index < cellCount; index++) {
    const previous = before.cells[index];
    const next = after.cells[index];
    const beforeName = previous?.name ?? null;
    const afterName = next?.name ?? null;
    if (!previous || !next || beforeName !== afterName) {
      failures.push(
        `Cell at index ${index} is missing or misaligned: before ${beforeName === null ? 'missing' : `"${beforeName}"`}, after ${afterName === null ? 'missing' : `"${afterName}"`}`
      );
      cells.push({ index, beforeName, afterName, change: null });
      continue;
    }

    const change = horizontalDelta(previous.rect, next.rect);
    stable(`Cell "${previous.name}" x moved`, change.x);
    stable(`Cell "${previous.name}" width changed`, change.width);
    cells.push({ index, beforeName, afterName, change });
  }

  const targetName = before.cells[targetCellIndex]?.name;
  const targetLabel =
    targetName === undefined ? 'Target cell' : `Target cell "${targetName}"`;
  const slot = horizontalDelta(before.slot, after.slot);
  const control = {
    ...horizontalDelta(before.control, after.control),
    right: after.control.right - before.control.right,
  };
  const anchorRight = after.anchor.right - before.anchor.right;
  const triggerWidth = after.anchor.width - before.anchor.width;
  stable(`${targetLabel} slot x moved`, slot.x);
  stable(`${targetLabel} slot width changed`, slot.width);
  stable(`${targetLabel} control right edge moved`, control.right);
  stable(`${targetLabel} anchor right edge moved`, anchorRight);

  stable(`${targetLabel} inline control x moved`, control.x);
  stable(`${targetLabel} inline control width changed`, control.width);
  stable(`${targetLabel} trigger width changed`, triggerWidth);

  stable(
    'Row height changed while opening actions',
    after.rowHeight - before.rowHeight
  );
  const beforeDeltas = compareSnapshot('before', before);
  const afterDeltas = compareSnapshot('after', after);
  return {
    failures,
    deltas: {
      before: beforeDeltas,
      after: afterDeltas,
      cells,
      slot,
      control,
      anchorRight,
      triggerWidth,
    },
  };
}

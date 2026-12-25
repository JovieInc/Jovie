import type { KitBoard, KitBoardFrame, RegionRect } from './kit-board';

/**
 * Region-anchored regeneration for the kit artboard (JOV-17677).
 *
 * Marking a region on a frame produces a selection-anchored composer request
 * (docs/product/creative-workspace.md): the request is frozen to the board
 * revision, frame and exact asset version it was made on, so switching the
 * selection never retargets it. A result is accepted only when every pixel
 * outside the marked region is byte-identical to the base.
 */

export type RegionRequest = Readonly<{
  kind: 'artboard-region';
  artboardId: string;
  kitId: string;
  boardRevision: number;
  frameId: string;
  regionId: string;
  baseAssetVersionId: string;
  rect: RegionRect;
  note: string;
  /** Everything outside `rect` is locked and must come back unchanged. */
  frozen: 'outside-region';
}>;

export type RegionRequestError = 'frame-not-found' | 'region-not-found';

export function buildRegionRequest(
  input: { artboardId: string; kitId: string; board: KitBoard },
  frameId: string,
  regionId: string
):
  | { ok: true; request: RegionRequest }
  | { ok: false; reason: RegionRequestError } {
  const frame = input.board.head.state.frames.find(f => f.id === frameId);
  if (!frame) return { ok: false, reason: 'frame-not-found' };
  const region = frame.regions.find(r => r.id === regionId);
  if (!region) return { ok: false, reason: 'region-not-found' };
  return {
    ok: true,
    request: Object.freeze({
      kind: 'artboard-region',
      artboardId: input.artboardId,
      kitId: input.kitId,
      boardRevision: input.board.head.revision,
      frameId,
      regionId,
      baseAssetVersionId: frame.shot.assetVersionId,
      rect: region.rect,
      note: region.note,
      frozen: 'outside-region',
    }),
  };
}

/** Short label for the composer chip; never shows ids or JSON. */
export function regionRequestLabel(frame: KitBoardFrame, regionIndex: number) {
  const position = `row ${frame.cell.row + 1}, column ${frame.cell.col + 1}`;
  return `Region ${regionIndex + 1} on the shot at ${position}`;
}

export type PixelBox = Readonly<{
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}>;

/** Pixel bounds of a normalized rect, rounded outward so the edit area is never short. */
export function regionPixelBox(
  rect: RegionRect,
  width: number,
  height: number
): PixelBox {
  const lo = (v: number) => Math.floor(v + EPSILON);
  const hi = (v: number) => Math.ceil(v - EPSILON);
  return {
    x0: Math.max(0, lo(rect.x * width)),
    y0: Math.max(0, lo(rect.y * height)),
    x1: Math.min(width, hi((rect.x + rect.w) * width)),
    y1: Math.min(height, hi((rect.y + rect.h) * height)),
  };
}

/** Absorbs float noise such as 0.1 + 0.2 so a box never grows by a phantom pixel. */
const EPSILON = 1e-6;

export type RgbaImage = Readonly<{
  width: number;
  height: number;
  data: Uint8Array;
}>;

function assertSameShape(a: RgbaImage, b: RgbaImage) {
  if (
    a.width !== b.width ||
    a.height !== b.height ||
    a.data.length !== a.width * a.height * 4 ||
    b.data.length !== a.data.length
  ) {
    throw new RangeError('Region images must share RGBA dimensions');
  }
}

function inside(box: PixelBox, x: number, y: number) {
  return x >= box.x0 && x < box.x1 && y >= box.y0 && y < box.y1;
}

/** Pixels outside the region that differ from the base. Zero means the lock held. */
export function countChangedOutsideRegion(
  base: RgbaImage,
  candidate: RgbaImage,
  rect: RegionRect
): number {
  assertSameShape(base, candidate);
  const box = regionPixelBox(rect, base.width, base.height);
  let changed = 0;
  for (let y = 0; y < base.height; y += 1) {
    for (let x = 0; x < base.width; x += 1) {
      if (inside(box, x, y)) continue;
      const i = (y * base.width + x) * 4;
      if (
        base.data[i] !== candidate.data[i] ||
        base.data[i + 1] !== candidate.data[i + 1] ||
        base.data[i + 2] !== candidate.data[i + 2] ||
        base.data[i + 3] !== candidate.data[i + 3]
      ) {
        changed += 1;
      }
    }
  }
  return changed;
}

/**
 * Freeze the locked area: copy the candidate's pixels inside the region onto
 * the base. A model that repaints the whole frame still cannot move anything
 * outside the mark.
 */
export function compositeRegion(
  base: RgbaImage,
  candidate: RgbaImage,
  rect: RegionRect
): RgbaImage {
  assertSameShape(base, candidate);
  const box = regionPixelBox(rect, base.width, base.height);
  const data = new Uint8Array(base.data);
  for (let y = box.y0; y < box.y1; y += 1) {
    const start = (y * base.width + box.x0) * 4;
    const end = (y * base.width + box.x1) * 4;
    data.set(candidate.data.subarray(start, end), start);
  }
  return { width: base.width, height: base.height, data };
}

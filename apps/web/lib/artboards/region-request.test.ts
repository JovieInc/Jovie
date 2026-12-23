import { describe, expect, it } from 'vitest';
import { createKitBoard, editKitBoard } from './kit-board';
import {
  buildRegionRequest,
  compositeRegion,
  countChangedOutsideRegion,
  type RgbaImage,
  regionPixelBox,
} from './region-request';

function solid(width: number, height: number, value: number): RgbaImage {
  return {
    width,
    height,
    data: new Uint8Array(width * height * 4).fill(value),
  };
}

const rect = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 };

describe('region-anchored regeneration', () => {
  it('rounds the region outward to whole pixels', () => {
    expect(regionPixelBox({ x: 0.1, y: 0.1, w: 0.33, h: 0.2 }, 10, 10)).toEqual(
      { x0: 1, y0: 1, x1: 5, y1: 3 }
    );
  });

  it('freezes every pixel outside the region even when the model repainted the frame', () => {
    const base = solid(8, 8, 10);
    const repainted = solid(8, 8, 200);
    expect(countChangedOutsideRegion(base, repainted, rect)).toBe(64 - 16);
    const merged = compositeRegion(base, repainted, rect);
    expect(countChangedOutsideRegion(base, merged, rect)).toBe(0);
    const inside = (3 * 8 + 3) * 4;
    expect(merged.data[inside]).toBe(200);
    expect(merged.data[0]).toBe(10);
    expect(base.data[inside]).toBe(10);
  });

  it('refuses images of different shapes', () => {
    expect(() =>
      countChangedOutsideRegion(solid(4, 4, 0), solid(4, 5, 0), rect)
    ).toThrow(RangeError);
  });

  it('freezes the request to the board revision, frame and exact base version', () => {
    let board = createKitBoard();
    const add = editKitBoard(board, {
      expectedRevision: 1,
      operation: {
        type: 'add-frame',
        frameId: 'a',
        shot: {
          keptShotId: null,
          assetVersionId: '55555555-5555-4555-8555-555555555555',
          url: 'https://blob.example.test/a.png',
          width: 100,
          height: 100,
        },
      },
    });
    if (!add.ok) throw new Error(add.reason);
    const mark = editKitBoard(add.board, {
      expectedRevision: 2,
      operation: {
        type: 'mark-region',
        frameId: 'a',
        region: { id: 'r1', rect, note: 'Warmer light' },
      },
    });
    if (!mark.ok) throw new Error(mark.reason);
    board = mark.board;
    const built = buildRegionRequest(
      { artboardId: 'board-1', kitId: 'kit-1', board },
      'a',
      'r1'
    );
    expect(built).toEqual({
      ok: true,
      request: {
        kind: 'artboard-region',
        artboardId: 'board-1',
        kitId: 'kit-1',
        boardRevision: 3,
        frameId: 'a',
        regionId: 'r1',
        baseAssetVersionId: '55555555-5555-4555-8555-555555555555',
        rect,
        note: 'Warmer light',
        frozen: 'outside-region',
      },
    });
    expect(
      buildRegionRequest({ artboardId: 'b', kitId: 'k', board }, 'a', 'zz')
    ).toEqual({ ok: false, reason: 'region-not-found' });
  });
});

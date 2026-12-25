import { describe, expect, it } from 'vitest';
import {
  createKitBoard,
  editKitBoard,
  framesInReadingOrder,
  KIT_BOARD_COLUMNS,
  type KitBoard,
} from './kit-board';

const SHOT_A = '11111111-1111-4111-8111-111111111111';
const SHOT_B = '22222222-2222-4222-8222-222222222222';
const SHOT_A2 = '33333333-3333-4333-8333-333333333333';
const KEPT = '44444444-4444-4444-8444-444444444444';

const shot = (assetVersionId: string) => ({
  keptShotId: null,
  assetVersionId,
  url: `https://blob.example.test/${assetVersionId}.png`,
  width: 1080,
  height: 1350,
});

function apply(board: KitBoard, operation: unknown) {
  const result = editKitBoard(board, {
    expectedRevision: board.head.revision,
    operation,
  });
  if (!result.ok) throw new Error(result.reason);
  return result.board;
}

function withTwoFrames() {
  let board = createKitBoard();
  board = apply(board, { type: 'add-frame', frameId: 'a', shot: shot(SHOT_A) });
  board = apply(board, { type: 'add-frame', frameId: 'b', shot: shot(SHOT_B) });
  return board;
}

describe('kit artboard op-log', () => {
  it('lays frames on the grid in reading order and appends one frozen revision per edit', () => {
    let board = createKitBoard();
    for (let index = 0; index < KIT_BOARD_COLUMNS + 1; index += 1) {
      board = apply(board, {
        type: 'add-frame',
        frameId: `f${index}`,
        shot: shot(`${'0'.repeat(7)}${index}-0000-4000-8000-000000000000`),
      });
    }
    expect(board.head.revision).toBe(KIT_BOARD_COLUMNS + 2);
    expect(board.history).toHaveLength(KIT_BOARD_COLUMNS + 2);
    const last = board.head.state.frames.at(-1);
    expect(last?.cell).toEqual({ col: 0, row: 1 });
    expect(framesInReadingOrder(board.head.state).map(f => f.id)[0]).toBe('f0');
    expect(Object.isFrozen(board.head.state.frames)).toBe(true);
  });

  it('keeps with a kept shot id and passes, rejecting a repeat decision', () => {
    let board = withTwoFrames();
    expect(
      editKitBoard(board, {
        expectedRevision: board.head.revision,
        operation: { type: 'decide', frameId: 'a', decision: 'kept' },
      })
    ).toEqual({ ok: false, reason: 'keep-needs-shot' });
    board = apply(board, {
      type: 'decide',
      frameId: 'a',
      decision: 'kept',
      keptShotId: KEPT,
    });
    board = apply(board, { type: 'decide', frameId: 'b', decision: 'passed' });
    const [a, b] = board.head.state.frames;
    expect(a?.decision).toBe('kept');
    expect(a?.shot.keptShotId).toBe(KEPT);
    expect(b?.decision).toBe('passed');
    expect(
      editKitBoard(board, {
        expectedRevision: board.head.revision,
        operation: { type: 'decide', frameId: 'b', decision: 'passed' },
      })
    ).toEqual({ ok: false, reason: 'unchanged' });
  });

  it('rejects stale revisions and restores an earlier state as a new revision', () => {
    const board = withTwoFrames();
    const moved = apply(board, {
      type: 'move-frame',
      frameId: 'a',
      cell: { col: 3, row: 2 },
    });
    expect(
      editKitBoard(moved, {
        expectedRevision: board.head.revision,
        operation: {
          type: 'move-frame',
          frameId: 'b',
          cell: { col: 2, row: 2 },
        },
      })
    ).toEqual({ ok: false, reason: 'stale-revision' });
    const restored = apply(moved, {
      type: 'restore',
      revision: board.head.revision,
    });
    expect(restored.head.restoredFrom).toBe(board.head.revision);
    expect(restored.head.state).toEqual(board.head.state);
    expect(restored.history).toHaveLength(moved.history.length + 1);
  });

  it('only lands a regeneration on the marked region of the exact base shot', () => {
    let board = withTwoFrames();
    const region = {
      id: 'r1',
      rect: { x: 0.1, y: 0.2, w: 0.3, h: 0.3 },
      note: 'Swap the jacket',
    };
    board = apply(board, { type: 'mark-region', frameId: 'a', region });
    const regen = {
      type: 'apply-regeneration',
      frameId: 'a',
      regionId: 'r1',
      baseAssetVersionId: SHOT_A,
      shot: shot(SHOT_A2),
      outsideRegionChangedPixels: 0,
    };
    expect(
      editKitBoard(board, {
        expectedRevision: board.head.revision,
        operation: { ...regen, outsideRegionChangedPixels: 12 },
      })
    ).toEqual({ ok: false, reason: 'invalid-edit' });
    expect(
      editKitBoard(board, {
        expectedRevision: board.head.revision,
        operation: { ...regen, baseAssetVersionId: SHOT_B },
      })
    ).toEqual({ ok: false, reason: 'stale-base' });
    expect(
      editKitBoard(board, {
        expectedRevision: board.head.revision,
        operation: { ...regen, regionId: 'nope' },
      })
    ).toEqual({ ok: false, reason: 'region-not-found' });
    board = apply(board, regen);
    const frame = board.head.state.frames[0];
    expect(frame?.shot.assetVersionId).toBe(SHOT_A2);
    expect(frame?.regions).toEqual([]);
    expect(frame?.decision).toBe('pending');
  });

  it.each([
    {
      type: 'add-frame',
      frameId: 'x',
      shot: { ...shot(SHOT_A), html: '<div/>' },
    },
    { type: 'set-layer', frameId: 'a', layer: 2 },
    { type: 'set-token', token: 'color.accent' },
    {
      type: 'mark-region',
      frameId: 'a',
      region: { id: 'r', rect: { x: 0.9, y: 0, w: 0.5, h: 0.5 }, note: 'x' },
    },
    {
      type: 'move-frame',
      frameId: 'a',
      cell: { col: KIT_BOARD_COLUMNS, row: 0 },
    },
  ])('rejects operations outside the typed contract %#', operation => {
    const board = withTwoFrames();
    expect(
      editKitBoard(board, { expectedRevision: board.head.revision, operation })
    ).toEqual({
      ok: false,
      reason: 'invalid-edit',
    });
  });
});

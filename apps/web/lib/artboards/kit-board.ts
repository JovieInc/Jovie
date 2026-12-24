import { z } from 'zod';
import {
  createOpLog,
  editOpLog,
  hydrateOpLog,
  type OpLog,
  type OpLogRevision,
} from './op-log';

/**
 * Artboard view of a kit collection in Work (JOV-17677).
 *
 * Frames sit on a fixed-column grid. Every change is a typed operation that
 * appends one revision; restore appends a copy of an earlier state. There are
 * no layer, prop or token panels: the only edits are placement, keep/pass,
 * marking a region, and accepting a region-only regeneration.
 */

export const KIT_BOARD_COLUMNS = 4;
export const KIT_BOARD_MAX_FRAMES = 200;
export const KIT_BOARD_MAX_REGIONS = 8;

const idSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/);
const unit = z.number().min(0).max(1);

export const regionRectSchema = z
  .object({ x: unit, y: unit, w: unit, h: unit })
  .strict()
  .refine(r => r.w > 0 && r.h > 0, 'Region is empty')
  .refine(
    r => r.x + r.w <= 1 + 1e-9 && r.y + r.h <= 1 + 1e-9,
    'Region overflows'
  );

export const frameShotSchema = z
  .object({
    keptShotId: z.uuid().nullable(),
    assetVersionId: z.uuid(),
    url: z.url(),
    width: z.number().int().positive().max(16384),
    height: z.number().int().positive().max(16384),
  })
  .strict();

const cellSchema = z
  .object({
    col: z
      .number()
      .int()
      .min(0)
      .max(KIT_BOARD_COLUMNS - 1),
    row: z.number().int().min(0).max(KIT_BOARD_MAX_FRAMES),
  })
  .strict();

const regionSchema = z
  .object({
    id: idSchema,
    rect: regionRectSchema,
    note: z.string().trim().min(1).max(500),
  })
  .strict();

export const kitBoardOperationSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('add-frame'),
      frameId: idSchema,
      shot: frameShotSchema,
      cell: cellSchema.optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('move-frame'),
      frameId: idSchema,
      cell: cellSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal('decide'),
      frameId: idSchema,
      decision: z.enum(['kept', 'passed']),
      keptShotId: z.uuid().optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('mark-region'),
      frameId: idSchema,
      region: regionSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal('clear-region'),
      frameId: idSchema,
      regionId: idSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal('apply-regeneration'),
      frameId: idSchema,
      regionId: idSchema,
      baseAssetVersionId: z.uuid(),
      shot: frameShotSchema,
      outsideRegionChangedPixels: z.literal(0),
    })
    .strict(),
  z
    .object({
      type: z.literal('restore'),
      revision: z.number().int().positive(),
    })
    .strict(),
]);

export const kitBoardEditSchema = z
  .object({
    expectedRevision: z.number().int().positive(),
    operation: kitBoardOperationSchema,
  })
  .strict();

export type RegionRect = z.infer<typeof regionRectSchema>;
export type FrameShot = z.infer<typeof frameShotSchema>;
export type KitBoardOperation = z.infer<typeof kitBoardOperationSchema>;
type FrameOperation = Exclude<KitBoardOperation, { type: 'restore' }>;

export type KitBoardFrame = Readonly<{
  id: string;
  cell: z.infer<typeof cellSchema>;
  shot: FrameShot;
  decision: 'pending' | 'kept' | 'passed';
  regions: readonly z.infer<typeof regionSchema>[];
}>;

export type KitBoardState = Readonly<{
  columns: number;
  frames: readonly KitBoardFrame[];
}>;

export type KitBoardRevision = OpLogRevision<KitBoardState, FrameOperation>;
export type KitBoard = OpLog<KitBoardState, FrameOperation>;

export type KitBoardEditReason =
  | 'invalid-edit'
  | 'stale-revision'
  | 'unknown-revision'
  | 'frame-exists'
  | 'frame-not-found'
  | 'board-full'
  | 'cell-occupied'
  | 'unchanged'
  | 'too-many-regions'
  | 'region-exists'
  | 'region-not-found'
  | 'stale-base'
  | 'keep-needs-shot';

type ReduceResult =
  | { ok: true; state: KitBoardState }
  | { ok: false; reason: KitBoardEditReason };

export function createKitBoard(): KitBoard {
  return createOpLog<KitBoardState, FrameOperation>({
    columns: KIT_BOARD_COLUMNS,
    frames: [],
  });
}

export function hydrateKitBoard(
  revisions: readonly KitBoardRevision[]
): KitBoard {
  return hydrateOpLog(revisions);
}

/** First empty cell in reading order. */
export function nextFreeCell(state: KitBoardState) {
  const taken = new Set(state.frames.map(f => `${f.cell.row}:${f.cell.col}`));
  for (let index = 0; ; index += 1) {
    const cell = {
      col: index % state.columns,
      row: Math.floor(index / state.columns),
    };
    if (!taken.has(`${cell.row}:${cell.col}`)) return cell;
  }
}

function replaceFrame(
  state: KitBoardState,
  frameId: string,
  update: (frame: KitBoardFrame) => KitBoardFrame | KitBoardEditReason
): ReduceResult {
  const frame = state.frames.find(f => f.id === frameId);
  if (!frame) return { ok: false, reason: 'frame-not-found' };
  const next = update(frame);
  if (typeof next === 'string') return { ok: false, reason: next };
  return {
    ok: true,
    state: {
      ...state,
      frames: state.frames.map(f => (f.id === frameId ? next : f)),
    },
  };
}

function reduceKitBoard(
  state: KitBoardState,
  op: FrameOperation
): ReduceResult {
  switch (op.type) {
    case 'add-frame': {
      if (state.frames.some(f => f.id === op.frameId)) {
        return { ok: false, reason: 'frame-exists' };
      }
      if (state.frames.length >= KIT_BOARD_MAX_FRAMES) {
        return { ok: false, reason: 'board-full' };
      }
      const cell = op.cell ?? nextFreeCell(state);
      if (
        state.frames.some(
          f => f.cell.col === cell.col && f.cell.row === cell.row
        )
      ) {
        return { ok: false, reason: 'cell-occupied' };
      }
      return {
        ok: true,
        state: {
          ...state,
          frames: [
            ...state.frames,
            {
              id: op.frameId,
              cell,
              shot: op.shot,
              decision: 'pending',
              regions: [],
            },
          ],
        },
      };
    }
    case 'move-frame': {
      const occupant = state.frames.find(
        f => f.cell.col === op.cell.col && f.cell.row === op.cell.row
      );
      if (occupant?.id === op.frameId)
        return { ok: false, reason: 'unchanged' };
      if (occupant) return { ok: false, reason: 'cell-occupied' };
      return replaceFrame(state, op.frameId, frame => ({
        ...frame,
        cell: op.cell,
      }));
    }
    case 'decide':
      return replaceFrame(state, op.frameId, frame => {
        if (frame.decision === op.decision) return 'unchanged';
        if (op.decision === 'kept') {
          const keptShotId = op.keptShotId ?? frame.shot.keptShotId;
          if (!keptShotId) return 'keep-needs-shot';
          return {
            ...frame,
            decision: 'kept',
            shot: { ...frame.shot, keptShotId },
          };
        }
        return { ...frame, decision: 'passed' };
      });
    case 'mark-region':
      return replaceFrame(state, op.frameId, frame => {
        if (frame.regions.some(r => r.id === op.region.id))
          return 'region-exists';
        if (frame.regions.length >= KIT_BOARD_MAX_REGIONS)
          return 'too-many-regions';
        return { ...frame, regions: [...frame.regions, op.region] };
      });
    case 'clear-region':
      return replaceFrame(state, op.frameId, frame => {
        if (!frame.regions.some(r => r.id === op.regionId))
          return 'region-not-found';
        return {
          ...frame,
          regions: frame.regions.filter(r => r.id !== op.regionId),
        };
      });
    case 'apply-regeneration':
      return replaceFrame(state, op.frameId, frame => {
        if (frame.shot.assetVersionId !== op.baseAssetVersionId)
          return 'stale-base';
        if (!frame.regions.some(r => r.id === op.regionId))
          return 'region-not-found';
        if (
          op.shot.width !== frame.shot.width ||
          op.shot.height !== frame.shot.height
        ) {
          return 'stale-base';
        }
        return {
          ...frame,
          shot: op.shot,
          decision: 'pending',
          regions: frame.regions.filter(r => r.id !== op.regionId),
        };
      });
  }
}

export type KitBoardEditResult =
  | { ok: true; board: KitBoard }
  | { ok: false; reason: KitBoardEditReason };

/**
 * Validate and apply one edit to an already-authorized board. The store must
 * compare its persisted head and append the returned head atomically.
 */
export function editKitBoard(
  board: KitBoard,
  input: unknown
): KitBoardEditResult {
  const edit = kitBoardEditSchema.safeParse(input);
  if (!edit.success) return { ok: false, reason: 'invalid-edit' };
  const result = editOpLog(
    board,
    edit.data.expectedRevision,
    edit.data.operation as FrameOperation,
    reduceKitBoard
  );
  return result.ok ? { ok: true, board: result.log } : result;
}

/** Frames in reading order, the order keyboard review walks. */
export function framesInReadingOrder(state: KitBoardState) {
  return [...state.frames].sort(
    (a, b) => a.cell.row - b.cell.row || a.cell.col - b.cell.col
  );
}

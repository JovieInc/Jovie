import 'server-only';

import { createHash } from 'node:crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import sharp from 'sharp';
import {
  createKitBoard,
  editKitBoard,
  type KitBoard,
  type KitBoardEditReason,
  type KitBoardRevision,
  type KitBoardState,
  kitBoardEditSchema,
} from '@/lib/artboards/kit-board';
import {
  compositeRegion,
  countChangedOutsideRegion,
  type RegionRequest,
  type RgbaImage,
} from '@/lib/artboards/region-request';
import type { DbOrTransaction } from '@/lib/db';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';
import {
  kitArtboardRevisions,
  kitArtboards,
  kits,
} from '@/lib/db/schema/kit-library';
import type { LibraryJsonPayload } from '@/lib/db/schema/library-content-graph';
import type { KitArtboardView } from './kit-artboard-types';
import { KitLibraryError, type StoredFile } from './kit-library.server';
import { appendShotRevision, keepShotVersion } from './kit-shots.server';

/**
 * Persistence for the kit artboard (JOV-17677). The board is an append-only
 * revision log; an edit compares the stored head and appends head+1 in one
 * transaction, so two tabs can never both win the same revision.
 */

export class KitArtboardEditError extends Error {
  constructor(readonly reason: KitBoardEditReason | 'region-changed-outside') {
    super(reason);
    this.name = 'KitArtboardEditError';
  }
}

const HISTORY_LIMIT = 50;

function toRevision(
  row: typeof kitArtboardRevisions.$inferSelect
): KitBoardRevision {
  return {
    revision: row.revision,
    parentRevision: row.parentRevision,
    restoredFrom: row.restoredFrom,
    operation: (row.operation as KitBoardRevision['operation']) ?? null,
    state: row.state as unknown as KitBoardState,
  };
}

async function readHead(
  tx: DbOrTransaction,
  artboardId: string,
  revision: number
) {
  const [row] = await tx
    .select()
    .from(kitArtboardRevisions)
    .where(
      and(
        eq(kitArtboardRevisions.artboardId, artboardId),
        eq(kitArtboardRevisions.revision, revision)
      )
    )
    .limit(1);
  if (!row) throw new Error('Artboard head revision is missing');
  return toRevision(row);
}

async function view(
  handle: DbOrTransaction,
  artboard: { id: string; kitId: string; headRevision: number }
) {
  const rows = await handle
    .select({
      revision: kitArtboardRevisions.revision,
      operation: kitArtboardRevisions.operation,
      restoredFrom: kitArtboardRevisions.restoredFrom,
      createdAt: kitArtboardRevisions.createdAt,
    })
    .from(kitArtboardRevisions)
    .where(eq(kitArtboardRevisions.artboardId, artboard.id))
    .orderBy(desc(kitArtboardRevisions.revision))
    .limit(HISTORY_LIMIT);
  return {
    artboardId: artboard.id,
    kitId: artboard.kitId,
    head: await readHead(handle, artboard.id, artboard.headRevision),
    revisions: rows.map(row => ({
      revision: row.revision,
      operationType: (row.operation as { type?: string } | null)?.type ?? null,
      restoredFrom: row.restoredFrom,
      createdAt: row.createdAt.toISOString(),
    })),
  } satisfies KitArtboardView;
}

/** The kit's artboard, created with an empty revision 1 on first open. */
export async function openKitArtboard(input: {
  profileId: string;
  actorUserId: string;
  kitId: string;
}): Promise<KitArtboardView> {
  return runAtomicDbOperation(
    async tx => {
      const [kit] = await tx
        .select({ id: kits.id })
        .from(kits)
        .where(
          and(
            eq(kits.id, input.kitId),
            eq(kits.creatorProfileId, input.profileId)
          )
        )
        .limit(1);
      if (!kit) throw new KitLibraryError('kit_not_found', 'Kit not found');
      const [created] = await tx
        .insert(kitArtboards)
        .values({ creatorProfileId: input.profileId, kitId: input.kitId })
        .onConflictDoNothing({
          target: [kitArtboards.creatorProfileId, kitArtboards.kitId],
        })
        .returning({
          id: kitArtboards.id,
          kitId: kitArtboards.kitId,
          headRevision: kitArtboards.headRevision,
        });
      if (created) {
        const board = createKitBoard();
        await tx.insert(kitArtboardRevisions).values({
          artboardId: created.id,
          revision: 1,
          parentRevision: null,
          restoredFrom: null,
          operation: null,
          state: board.head.state as unknown as LibraryJsonPayload,
          actorUserId: input.actorUserId,
        });
        return view(tx, created);
      }
      const [artboard] = await tx
        .select({
          id: kitArtboards.id,
          kitId: kitArtboards.kitId,
          headRevision: kitArtboards.headRevision,
        })
        .from(kitArtboards)
        .where(
          and(
            eq(kitArtboards.creatorProfileId, input.profileId),
            eq(kitArtboards.kitId, input.kitId)
          )
        )
        .limit(1);
      if (!artboard) throw new Error('Artboard vanished');
      return view(tx, artboard);
    },
    { actorId: input.actorUserId, retry: 'serialization' }
  );
}

async function lockArtboard(
  tx: DbOrTransaction,
  profileId: string,
  kitId: string
) {
  const [artboard] = await tx
    .update(kitArtboards)
    .set({ updatedAt: new Date() })
    .where(
      and(
        eq(kitArtboards.creatorProfileId, profileId),
        eq(kitArtboards.kitId, kitId)
      )
    )
    .returning({
      id: kitArtboards.id,
      kitId: kitArtboards.kitId,
      headRevision: kitArtboards.headRevision,
    });
  if (!artboard)
    throw new KitLibraryError('kit_not_found', 'Artboard not found');
  return artboard;
}

/** Board with just the revisions an edit can reference: head and a restore target. */
async function boardFor(
  tx: DbOrTransaction,
  artboardId: string,
  head: number,
  restoreTo: number | null
): Promise<KitBoard> {
  const wanted = restoreTo && restoreTo !== head ? [restoreTo, head] : [head];
  const rows = await tx
    .select()
    .from(kitArtboardRevisions)
    .where(
      and(
        eq(kitArtboardRevisions.artboardId, artboardId),
        inArray(kitArtboardRevisions.revision, wanted)
      )
    );
  const history = rows.map(toRevision).sort((a, b) => a.revision - b.revision);
  const headRevision = history.find(r => r.revision === head);
  if (!headRevision) throw new Error('Artboard head revision is missing');
  return { head: headRevision, history };
}

async function appendEdit(
  tx: DbOrTransaction,
  input: { profileId: string; actorUserId: string; kitId: string },
  artboard: { id: string; kitId: string; headRevision: number },
  edit: unknown
) {
  const parsed = kitBoardEditSchema.safeParse(edit);
  if (!parsed.success) throw new KitArtboardEditError('invalid-edit');
  const operation = parsed.data.operation;
  const board = await boardFor(
    tx,
    artboard.id,
    artboard.headRevision,
    operation.type === 'restore' ? operation.revision : null
  );

  let finalEdit = parsed.data;
  if (
    operation.type === 'decide' &&
    operation.decision === 'kept' &&
    !operation.keptShotId
  ) {
    const frame = board.head.state.frames.find(f => f.id === operation.frameId);
    if (!frame) throw new KitArtboardEditError('frame-not-found');
    if (frame.decision !== 'kept') {
      const { keptShotId } = await keepShotVersion(tx, {
        ...input,
        assetVersionId: frame.shot.assetVersionId,
      });
      finalEdit = { ...parsed.data, operation: { ...operation, keptShotId } };
    }
  }

  const result = editKitBoard(board, finalEdit);
  if (!result.ok) throw new KitArtboardEditError(result.reason);
  const head = result.board.head;
  await tx.insert(kitArtboardRevisions).values({
    artboardId: artboard.id,
    revision: head.revision,
    parentRevision: head.parentRevision,
    restoredFrom: head.restoredFrom,
    operation: head.operation as unknown as LibraryJsonPayload,
    state: head.state as unknown as LibraryJsonPayload,
    actorUserId: input.actorUserId,
  });
  const [moved] = await tx
    .update(kitArtboards)
    .set({ headRevision: head.revision, updatedAt: new Date() })
    .where(
      and(
        eq(kitArtboards.id, artboard.id),
        eq(kitArtboards.headRevision, artboard.headRevision)
      )
    )
    .returning({
      id: kitArtboards.id,
      kitId: kitArtboards.kitId,
      headRevision: kitArtboards.headRevision,
    });
  if (!moved) throw new KitArtboardEditError('stale-revision');
  return moved;
}

/** Apply one typed edit (keep/pass, move, mark region, restore, ...). */
export async function editKitArtboard(input: {
  profileId: string;
  actorUserId: string;
  kitId: string;
  edit: unknown;
}): Promise<KitArtboardView> {
  return runAtomicDbOperation(
    async tx => {
      const artboard = await lockArtboard(tx, input.profileId, input.kitId);
      const moved = await appendEdit(tx, input, artboard, input.edit);
      return view(tx, moved);
    },
    { actorId: input.actorUserId, retry: 'serialization' }
  );
}

async function decodeRgba(bytes: Uint8Array): Promise<RgbaImage> {
  const { data, info } = await sharp(bytes)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: new Uint8Array(data) };
}

/**
 * Freeze everything outside the region: composite the candidate's region onto
 * the base, then prove no pixel outside it moved. Returns lossless PNG bytes.
 */
export async function freezeOutsideRegion(
  base: Uint8Array,
  candidate: Uint8Array,
  request: RegionRequest
) {
  const [before, after] = await Promise.all([
    decodeRgba(base),
    decodeRgba(candidate),
  ]);
  if (before.width !== after.width || before.height !== after.height) {
    throw new KitArtboardEditError('stale-base');
  }
  const merged = compositeRegion(before, after, request.rect);
  const outside = countChangedOutsideRegion(before, merged, request.rect);
  if (outside !== 0) throw new KitArtboardEditError('region-changed-outside');
  const png = await sharp(Buffer.from(merged.data), {
    raw: { width: merged.width, height: merged.height, channels: 4 },
  })
    .png()
    .toBuffer();
  return {
    png,
    width: merged.width,
    height: merged.height,
    sha256: createHash('sha256').update(png).digest('hex'),
    outsideRegionChangedPixels: outside,
  };
}

/**
 * Land a region regeneration: the frozen result becomes the next version of
 * the frame's shot stack and the board appends an apply-regeneration
 * revision. The caller stores `png` (from freezeOutsideRegion) first.
 */
export async function applyRegionRegeneration(input: {
  profileId: string;
  actorUserId: string;
  request: RegionRequest;
  file: StoredFile;
  width: number;
  height: number;
  evidence: LibraryJsonPayload;
}): Promise<KitArtboardView> {
  return runAtomicDbOperation(
    async tx => {
      const artboard = await lockArtboard(
        tx,
        input.profileId,
        input.request.kitId
      );
      if (artboard.id !== input.request.artboardId)
        throw new KitArtboardEditError('invalid-edit');
      const shot = await appendShotRevision(tx, {
        profileId: input.profileId,
        actorUserId: input.actorUserId,
        baseAssetVersionId: input.request.baseAssetVersionId,
        file: input.file,
        evidence: {
          ...input.evidence,
          regionRequest: input.request as unknown as LibraryJsonPayload,
        },
      });
      const moved = await appendEdit(
        tx,
        {
          profileId: input.profileId,
          actorUserId: input.actorUserId,
          kitId: input.request.kitId,
        },
        artboard,
        {
          expectedRevision: artboard.headRevision,
          operation: {
            type: 'apply-regeneration',
            frameId: input.request.frameId,
            regionId: input.request.regionId,
            baseAssetVersionId: input.request.baseAssetVersionId,
            shot: {
              keptShotId: null,
              assetVersionId: shot.assetVersionId,
              url: input.file.storageUrl,
              width: input.width,
              height: input.height,
            },
            outsideRegionChangedPixels: 0,
          },
        }
      );
      return view(tx, moved);
    },
    { actorId: input.actorUserId, retry: 'serialization' }
  );
}

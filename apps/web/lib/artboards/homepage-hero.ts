import { z } from 'zod';
import { createOpLog, editOpLog, type OpLog } from './op-log';

const heroComponentId = 'homepage-story-hero';
const spacingSchema = z.enum(['default', 'compact']);
const sourceShaSchema = z.string().regex(/^[0-9a-f]{40}$/);

export const homepageHeroBoard = {
  schemaVersion: 1,
  id: 'homepage-hero',
  componentId: heroComponentId,
  variant: 'left-none',
  frames: {
    desktop: { id: 'homepage-hero-desktop', width: 1440 },
    phone: { id: 'homepage-hero-phone', width: 390 },
  },
} as const;

const operationSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('set-spacing'),
      componentId: z.literal(heroComponentId),
      spacing: spacingSchema,
    })
    .strict(),
  z
    .object({
      type: z.literal('restore'),
      revision: z.number().int().positive(),
    })
    .strict(),
]);

const editSchema = z
  .object({
    expectedRevision: z.number().int().positive(),
    operation: operationSchema,
  })
  .strict();

type HeroState = Readonly<{
  sourceSha: string;
  spacing: z.infer<typeof spacingSchema>;
}>;

type HeroOperation = Extract<
  z.infer<typeof operationSchema>,
  { type: 'set-spacing' }
>;

type HeroRevision = Readonly<
  {
    revision: number;
    parentRevision: number | null;
    restoredFrom: number | null;
  } & HeroState
>;

type HeroBoard = Readonly<{
  schemaVersion: 1;
  boardId: typeof homepageHeroBoard.id;
  head: HeroRevision;
  history: readonly HeroRevision[];
}>;

type EditResult =
  | { ok: true; board: HeroBoard }
  | {
      ok: false;
      reason:
        | 'invalid-edit'
        | 'stale-revision'
        | 'unknown-revision'
        | 'unchanged-spacing';
    };

const logs = new WeakMap<HeroBoard, OpLog<HeroState, HeroOperation>>();

function toBoard(log: OpLog<HeroState, HeroOperation>): HeroBoard {
  const revisions = new WeakMap<object, HeroRevision>();
  const view = (entry: (typeof log.history)[number]) => {
    const cached = revisions.get(entry);
    if (cached) return cached;
    const revision: HeroRevision = Object.freeze({
      revision: entry.revision,
      parentRevision: entry.parentRevision,
      restoredFrom: entry.restoredFrom,
      sourceSha: entry.state.sourceSha,
      spacing: entry.state.spacing,
    });
    revisions.set(entry, revision);
    return revision;
  };
  const board: HeroBoard = Object.freeze({
    schemaVersion: homepageHeroBoard.schemaVersion,
    boardId: homepageHeroBoard.id,
    head: view(log.head),
    history: Object.freeze(log.history.map(view)),
  });
  logs.set(board, log);
  return board;
}

function withPrevious(
  previous: HeroBoard,
  log: OpLog<HeroState, HeroOperation>
): HeroBoard {
  const board = toBoard(log);
  const history = Object.freeze([
    ...previous.history,
    ...board.history.slice(previous.history.length),
  ]);
  const next: HeroBoard = Object.freeze({ ...board, history });
  logs.set(next, log);
  return next;
}

export function createHomepageHeroBoard(sourceSha: string): HeroBoard {
  return toBoard(
    createOpLog<HeroState, HeroOperation>({
      sourceSha: sourceShaSchema.parse(sourceSha),
      spacing: 'default',
    })
  );
}

/**
 * Transition for one already-authorized board. The store must atomically
 * compare its persisted head and append the returned revision.
 * The caller supplies the SHA of the source used to render the new revision.
 */
export function editHomepageHeroBoard(
  board: HeroBoard,
  input: unknown,
  sourceSha: string
): EditResult {
  const edit = editSchema.safeParse(input);
  const source = sourceShaSchema.safeParse(sourceSha);
  const log = logs.get(board);
  if (!edit.success || !source.success || !log) {
    return { ok: false, reason: 'invalid-edit' };
  }

  const result = editOpLog(
    log,
    edit.data.expectedRevision,
    edit.data.operation,
    (state, operation: HeroOperation) =>
      operation.spacing === state.spacing
        ? { ok: false, reason: 'unchanged-spacing' as const }
        : {
            ok: true,
            state: { sourceSha: source.data, spacing: operation.spacing },
          },
    { restoreState: restored => ({ ...restored, sourceSha: source.data }) }
  );
  if (!result.ok) return result;
  return { ok: true, board: withPrevious(board, result.log) };
}

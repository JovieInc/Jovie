import { z } from 'zod';

const heroComponentId = 'homepage-story-hero';
const spacingSchema = z.enum(['default', 'compact']);
const sourceShaSchema = z.string().regex(/^[0-9a-f]{40}$/);

export const homepageHeroBoard = {
  schemaVersion: 1,
  id: 'homepage-hero',
  componentId: heroComponentId,
  variant: 'centered-search',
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

type HeroRevision = Readonly<{
  revision: number;
  parentRevision: number | null;
  restoredFrom: number | null;
  sourceSha: string;
  spacing: z.infer<typeof spacingSchema>;
}>;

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

export function createHomepageHeroBoard(sourceSha: string): HeroBoard {
  const head = Object.freeze({
    revision: 1,
    parentRevision: null,
    restoredFrom: null,
    sourceSha: sourceShaSchema.parse(sourceSha),
    spacing: 'default' as const,
  });

  return Object.freeze({
    schemaVersion: homepageHeroBoard.schemaVersion,
    boardId: homepageHeroBoard.id,
    head,
    history: Object.freeze([head]),
  });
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
  if (!edit.success || !source.success) {
    return { ok: false, reason: 'invalid-edit' };
  }

  const { expectedRevision, operation } = edit.data;
  if (expectedRevision !== board.head.revision) {
    return { ok: false, reason: 'stale-revision' };
  }

  let spacing: HeroRevision['spacing'];
  let restoredFrom: number | null = null;

  if (operation.type === 'restore') {
    const previous = board.history.find(
      revision => revision.revision === operation.revision
    );
    if (!previous) {
      return { ok: false, reason: 'unknown-revision' };
    }
    spacing = previous.spacing;
    restoredFrom = previous.revision;
  } else {
    spacing = operation.spacing;
    if (spacing === board.head.spacing) {
      return { ok: false, reason: 'unchanged-spacing' };
    }
  }

  const head = Object.freeze({
    revision: board.head.revision + 1,
    parentRevision: board.head.revision,
    restoredFrom,
    sourceSha: source.data,
    spacing,
  });

  return {
    ok: true,
    board: Object.freeze({
      ...board,
      head,
      history: Object.freeze([...board.history, head]),
    }),
  };
}

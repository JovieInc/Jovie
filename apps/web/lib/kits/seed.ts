import { z } from 'zod';
import virtualModels from '../../../../canon/virtual-models.json';
import type { CanonicalRef, KitElement } from './schema';
import { createElement, lockElement } from './versioning';

export const MODEL_IDENTITY_VIEWS = [
  'portrait',
  'three-quarter',
  'full-body-front',
  'profile',
] as const;
export type ModelIdentityView = (typeof MODEL_IDENTITY_VIEWS)[number];

const SEEDABLE_MODEL_STATUSES = new Set(['active', 'recertified']);

const castingModelSchema = z.object({
  id: z.string().min(1),
  status: z.string(),
  sex: z.string(),
  age: z.number(),
  heightCm: z.number(),
  build: z.string(),
  hair: z.string(),
  eyes: z.string(),
  face: z.string(),
  traits: z.array(z.string()),
  stylingConstraints: z.array(z.string()),
});

export const castingBoardSourceSchema = z.object({
  views: z.array(z.string()),
  castingBoard: z.object({ recertifiedAt: z.string().min(1) }),
  generationPolicy: z.object({
    worldCoherence: z.object({ requiredParts: z.array(z.string()) }),
  }),
  boardDecisions: z.array(z.object({ id: z.string(), status: z.string() })),
  models: z.array(castingModelSchema),
  removed: z.array(z.string()),
});
export type CastingBoardSource = z.infer<typeof castingBoardSourceSchema>;
type CastingModel = z.infer<typeof castingModelSchema>;

export const CASTING_BOARD_SOURCE_PATH = 'canon/virtual-models.json';

export function loadCastingBoard(
  raw: unknown = virtualModels
): CastingBoardSource {
  const board = castingBoardSourceSchema.parse(raw);
  const views = [...board.views].sort().join(',');
  if (views !== [...MODEL_IDENTITY_VIEWS].sort().join(',')) {
    throw new Error(
      `casting board views ${board.views.join(', ')} do not match the kit identity views`
    );
  }
  return board;
}

export type ModelRefUrlResolver = (
  modelId: string,
  view: ModelIdentityView
) => string;

/** Stable placeholder URI until the comp-card images have hosted URLs. */
export const defaultModelRefUrl: ModelRefUrlResolver = (modelId, view) =>
  `virtual-model://${encodeURIComponent(modelId)}/${view}`;

export function modelIdentitySpec(model: CastingModel): string {
  return [
    `${model.sex}, ${model.age}, ${model.heightCm} cm`,
    `build: ${model.build}`,
    `hair: ${model.hair}`,
    `eyes: ${model.eyes}`,
    `face: ${model.face}`,
    model.traits.length > 0 ? `traits: ${model.traits.join('; ')}` : '',
    model.stylingConstraints.length > 0
      ? `constraints: ${model.stylingConstraints.join('; ')}`
      : '',
  ]
    .filter(Boolean)
    .join('. ');
}

function assertSeedable(model: CastingModel, board: CastingBoardSource) {
  if (!SEEDABLE_MODEL_STATUSES.has(model.status)) {
    throw new Error(
      `casting model ${model.id} has status "${model.status}"; only active or recertified models can seed a kit`
    );
  }
  const decision = board.boardDecisions.find(d => d.id === model.id);
  if (board.removed.includes(model.id) || decision?.status === 'kill') {
    throw new Error(`casting model ${model.id} was removed from the board`);
  }
}

export function seedModelElement(
  model: CastingModel,
  board: CastingBoardSource,
  resolveRefUrl: ModelRefUrlResolver = defaultModelRefUrl
): KitElement {
  assertSeedable(model, board);
  const canonicalRefs: CanonicalRef[] = MODEL_IDENTITY_VIEWS.map(view => ({
    url: resolveRefUrl(model.id, view),
    view,
  }));
  return lockElement(
    createElement({
      id: `model:${model.id}`,
      type: 'model',
      canonicalRefs,
      spec: modelIdentitySpec(model),
      tags: ['subject'],
      provenance: {
        source: 'imported',
        originAssetId: `${CASTING_BOARD_SOURCE_PATH}#${model.id}`,
      },
    }),
    new Date(`${board.castingBoard.recertifiedAt}T00:00:00.000Z`)
  );
}

/**
 * Seeds every casting-board model as a locked `model` element. Fails closed:
 * one model outside active/recertified stops the whole seed.
 */
export function seedModelElements(
  options: {
    board?: CastingBoardSource;
    resolveRefUrl?: ModelRefUrlResolver;
  } = {}
): readonly KitElement[] {
  const board = options.board ?? loadCastingBoard();
  return board.models.map(model =>
    seedModelElement(model, board, options.resolveRefUrl)
  );
}

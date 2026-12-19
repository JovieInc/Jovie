import type { CanonicalRef, Kit, KitElement } from './schema';
import { MODEL_IDENTITY_VIEWS } from './seed';
import { resolveShotElements, type ShotSpec } from './shot-spec';

export interface ImageModelRefLimit {
  readonly label: string;
  readonly maxRefs: number;
  readonly maxCharacters?: number;
}

/** Per-call reference image limits of each pinned image model. */
export const IMAGE_MODEL_REF_LIMITS = {
  'gpt-image': { label: 'GPT Image', maxRefs: 16 },
  'nano-banana-2.1': {
    label: 'Nano Banana 2.1',
    maxRefs: 14,
    maxCharacters: 4,
  },
  'flux-2': { label: 'FLUX.2', maxRefs: 8 },
} as const satisfies Record<string, ImageModelRefLimit>;
export type ImageModelId = keyof typeof IMAGE_MODEL_REF_LIMITS;

export const MIN_REFS_PER_CALL = 4;
export const MAX_REFS_PER_CALL = 8;

export function refLimitFor(modelId: ImageModelId): ImageModelRefLimit {
  return IMAGE_MODEL_REF_LIMITS[modelId];
}

/** Refs we send per call: 8 at most, never more than the model accepts. */
export function refBudgetFor(modelId: ImageModelId): number {
  return Math.min(MAX_REFS_PER_CALL, refLimitFor(modelId).maxRefs);
}

export interface PickedRef extends CanonicalRef {
  readonly elementId: string;
  readonly elementVersion: number;
}

/** Model identity angles, most identity-bearing first. */
export const IDENTITY_VIEW_PRIORITY = [
  'portrait',
  'three-quarter',
  'profile',
  'full-body-front',
] as const satisfies readonly (typeof MODEL_IDENTITY_VIEWS)[number][];

function identityRank(ref: CanonicalRef): number {
  const rank = (IDENTITY_VIEW_PRIORITY as readonly string[]).indexOf(ref.view);
  return rank === -1 ? IDENTITY_VIEW_PRIORITY.length : rank;
}

function toPicked(element: KitElement, ref: CanonicalRef): PickedRef {
  return { ...ref, elementId: element.id, elementVersion: element.version };
}

/**
 * Orders every candidate ref for the shot:
 * 1. the two primary identity angles (portrait, three-quarter) of each
 *    character, interleaved so every character gets a portrait first;
 * 2. the first ref of every other resolved element, in ShotSpec order;
 * 3. the remaining identity angles of each character;
 * 4. every other remaining ref, in ShotSpec and element order.
 */
export function rankShotRefs(kit: Kit, spec: ShotSpec): readonly PickedRef[] {
  const resolved = resolveShotElements(kit, spec);
  const characters = resolved.find(p => p.part === 'character')?.elements ?? [];
  const others = resolved
    .filter(p => p.part !== 'character')
    .flatMap(p => p.elements);

  const characterRefs = characters.map(element =>
    element.canonicalRefs
      .map((ref, index) => ({ ref, index }))
      .sort(
        (a, b) => identityRank(a.ref) - identityRank(b.ref) || a.index - b.index
      )
      .map(({ ref }) => toPicked(element, ref))
  );

  const primaryIdentity: PickedRef[] = [];
  for (let angle = 0; angle < 2; angle += 1) {
    for (const refs of characterRefs) {
      const ref = refs[angle];
      if (ref) primaryIdentity.push(ref);
    }
  }
  const firstOfOthers = others.flatMap(element => {
    const first = element.canonicalRefs[0];
    return first ? [toPicked(element, first)] : [];
  });
  const restIdentity = characterRefs.flatMap(refs => refs.slice(2));
  const restOthers = others.flatMap(element =>
    element.canonicalRefs.slice(1).map(ref => toPicked(element, ref))
  );

  const seen = new Set<string>();
  return [
    ...primaryIdentity,
    ...firstOfOthers,
    ...restIdentity,
    ...restOthers,
  ].filter(ref => {
    if (seen.has(ref.url)) return false;
    seen.add(ref.url);
    return true;
  });
}

/**
 * Picks up to the model's per-call budget of refs for a shot. Deterministic:
 * the same kit, spec and model always return the same refs in the same order.
 * Fewer than MIN_REFS_PER_CALL is returned as-is; the pre-checks reject it.
 */
export function pickRefs(
  kit: Kit,
  spec: ShotSpec,
  modelId: ImageModelId
): readonly PickedRef[] {
  return rankShotRefs(kit, spec).slice(0, refBudgetFor(modelId));
}

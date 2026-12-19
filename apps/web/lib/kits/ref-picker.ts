import type { CanonicalRef, Kit, KitElement } from './schema';
import { MODEL_IDENTITY_VIEWS } from './seed';
import {
  resolveShotElements,
  SHOT_SPEC_PARTS,
  type ShotSpec,
} from './shot-spec';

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

type RankKey = readonly [tier: number, major: number, minor: number];

interface RankedRef {
  readonly key: RankKey;
  readonly ref: PickedRef;
}

function compareKeys(a: RankKey, b: RankKey): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/**
 * Orders every candidate ref for the shot:
 * 0. the two primary identity angles (portrait, three-quarter) of each
 *    character, interleaved so every character gets a portrait first;
 * 1. the first ref of every other resolved element, in ShotSpec order;
 * 2. the remaining identity angles of each character;
 * 3. every other remaining ref, in ShotSpec and element order.
 * Duplicate URLs keep their highest-priority slot.
 */
export function rankShotRefs(kit: Kit, spec: ShotSpec): readonly PickedRef[] {
  const resolved = resolveShotElements(kit, spec);
  const ranked: RankedRef[] = [];

  resolved.character.forEach((element, characterIndex) => {
    element.canonicalRefs
      .toSorted((a, b) => identityRank(a) - identityRank(b))
      .forEach((ref, angle) => {
        ranked.push({
          key:
            angle < 2 ? [0, angle, characterIndex] : [2, characterIndex, angle],
          ref: toPicked(element, ref),
        });
      });
  });

  SHOT_SPEC_PARTS.filter(part => part !== 'character')
    .flatMap(part => resolved[part])
    .forEach((element, elementIndex) => {
      element.canonicalRefs.forEach((ref, refIndex) => {
        ranked.push({
          key: [refIndex === 0 ? 1 : 3, elementIndex, refIndex],
          ref: toPicked(element, ref),
        });
      });
    });

  const seen = new Set<string>();
  return ranked
    .toSorted((a, b) => compareKeys(a.key, b.key))
    .map(entry => entry.ref)
    .filter(ref => {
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

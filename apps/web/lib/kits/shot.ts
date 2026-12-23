import { z } from 'zod';
import {
  GATEWAY_ALLOWED_IMAGE_MODELS,
  isGatewayBannedModel,
} from '@/lib/constants/ai-models';
import { findKitDrift } from './lock';
import {
  contentDigest,
  type KitElementKind,
  type KitPin,
  kitIdSchema,
  type LockedKit,
  type LockedKitElement,
} from './schema';

/**
 * Reference images each pinned image model accepts per generation. FLUX 3.1
 * publishes no limit yet, so it inherits FLUX.2's documented API limit of 8.
 * A model missing here cannot run a kit shot.
 */
export const KIT_IMAGE_MODEL_REF_LIMITS: Readonly<Record<string, number>> = {
  'bfl/flux-3.1-image': 8,
  'meta/muse-image-2.0': 10,
};

export const MIN_REFS_PER_SHOT = 4;
export const MAX_REFS_PER_SHOT = 8;

/** canon/virtual-models.json generationPolicy.worldCoherence.requiredParts, mapped to the kit. */
export const SHOT_CONTRACT: Readonly<
  Record<string, KitElementKind | 'activity'>
> = {
  character: 'model',
  wardrobe: 'outfit',
  environment: 'location',
  props: 'prop',
  activity: 'activity',
  lighting: 'style',
};

/**
 * Activity text may describe the action only. Identity, wardrobe, setting and
 * light come from locked elements, so text that restates them is refused.
 */
const KIT_OVERRIDE_PATTERN =
  /\b(wearing|dressed|outfit|background|backdrop|lighting|lit by|setting|location|septum|bull-?ring)\b|https?:\/\//i;

export const shotSchema = z
  .object({
    model: kitIdSchema,
    outfit: kitIdSchema,
    location: kitIdSchema,
    style: kitIdSchema,
    props: z.array(kitIdSchema).min(1).max(3),
    activity: z.string().trim().min(3).max(160),
  })
  .strict();

export type KitShot = z.infer<typeof shotSchema>;

export type KitShotViolation = Readonly<{
  rule:
    | 'invalid-shot'
    | 'kit-drift'
    | 'image-model'
    | 'unknown-element'
    | 'wrong-kind'
    | 'not-campaign-eligible'
    | 'activity-overrides-kit'
    | 'insufficient-refs';
  message: string;
}>;

export type PickedRef = Readonly<{
  elementId: string;
  sha256: string;
  url: string;
  view?: string;
}>;

export type KitShotProvenance = Readonly<{
  kit: KitPin;
  imageModelId: string;
  elements: readonly Readonly<{
    id: string;
    version: number;
    digest: string;
  }>[];
  refs: readonly string[];
  activity: string;
  digest: string;
}>;

export type KitShotPlan =
  | {
      ok: true;
      refs: readonly PickedRef[];
      elements: readonly LockedKitElement[];
      provenance: KitShotProvenance;
    }
  | { ok: false; violations: readonly KitShotViolation[] };

function imageModelLimit(imageModelId: string): number | null {
  if (isGatewayBannedModel(imageModelId)) return null;
  if (!GATEWAY_ALLOWED_IMAGE_MODELS.includes(imageModelId)) return null;
  return KIT_IMAGE_MODEL_REF_LIMITS[imageModelId] ?? null;
}

/**
 * Picks references: one per pinned element first (identity, wardrobe, setting,
 * light, props), then fills remaining slots by the same priority so the model
 * identity gets the most views. Deterministic for a given kit and shot.
 */
function pickRefs(
  ordered: readonly LockedKitElement[],
  budget: number
): PickedRef[] {
  const picked: PickedRef[] = [];
  const used = new Set<string>();
  const cursors = ordered.map(() => 0);
  const take = (index: number): boolean => {
    const element = ordered[index];
    while (cursors[index] < element.refs.length) {
      const ref = element.refs[cursors[index]++];
      if (used.has(ref.sha256)) continue;
      used.add(ref.sha256);
      picked.push({ elementId: element.id, ...ref });
      return true;
    }
    return false;
  };

  for (
    let index = 0;
    index < ordered.length && picked.length < budget;
    index++
  ) {
    take(index);
  }
  for (let index = 0; index < ordered.length && picked.length < budget; ) {
    if (!take(index)) index++;
  }
  return picked;
}

/**
 * The one gate every kit generation passes before any model call: the kit
 * must match its pin, every world-coherence part must resolve to a locked,
 * campaign-eligible element of the right kind, and the refs must fit the
 * pinned model. Returns the refs to send and the provenance to record.
 */
export function planKitShot(input: {
  kit: LockedKit;
  pin: KitPin;
  imageModelId: string;
  shot: unknown;
}): KitShotPlan {
  const { kit, pin, imageModelId } = input;
  const violations: KitShotViolation[] = [];

  for (const message of findKitDrift(kit, pin)) {
    violations.push({ rule: 'kit-drift', message });
  }

  const limit = imageModelLimit(imageModelId);
  if (limit === null) {
    violations.push({
      rule: 'image-model',
      message: `${imageModelId} is not a pinned kit image model`,
    });
  }

  const parsed = shotSchema.safeParse(input.shot);
  if (!parsed.success) {
    violations.push(
      ...parsed.error.issues.map(issue => ({
        rule: 'invalid-shot' as const,
        message: `${issue.path.join('.')}: ${issue.message}`,
      }))
    );
    return { ok: false, violations };
  }
  const shot = parsed.data;

  if (KIT_OVERRIDE_PATTERN.test(shot.activity)) {
    violations.push({
      rule: 'activity-overrides-kit',
      message:
        'activity may describe the action only; identity, wardrobe, setting and light come from the kit',
    });
  }

  const wanted: [string, KitElementKind][] = [
    [shot.model, 'model'],
    [shot.outfit, 'outfit'],
    [shot.location, 'location'],
    [shot.style, 'style'],
    ...shot.props.map(id => [id, 'prop'] as [string, KitElementKind]),
  ];
  const ordered: LockedKitElement[] = [];
  for (const [id, kind] of wanted) {
    const element = kit.elements.find(candidate => candidate.id === id);
    if (!element) {
      violations.push({
        rule: 'unknown-element',
        message: `${id} is not in kit ${kit.id}`,
      });
      continue;
    }
    if (element.kind !== kind) {
      violations.push({
        rule: 'wrong-kind',
        message: `${id} is a ${element.kind}, not a ${kind}`,
      });
      continue;
    }
    if (!element.campaignEligible) {
      violations.push({
        rule: 'not-campaign-eligible',
        message: `${id} is locked but not cleared for campaigns`,
      });
      continue;
    }
    if (!ordered.includes(element)) ordered.push(element);
  }

  const budget = Math.min(MAX_REFS_PER_SHOT, limit ?? MAX_REFS_PER_SHOT);
  const refs = pickRefs(ordered, budget);
  if (refs.length < MIN_REFS_PER_SHOT) {
    violations.push({
      rule: 'insufficient-refs',
      message: `shot resolves ${refs.length} reference images; at least ${MIN_REFS_PER_SHOT} are required`,
    });
  }

  if (violations.length > 0) return { ok: false, violations };

  const body = {
    kit: { kitId: kit.id, version: kit.version, digest: kit.digest },
    imageModelId,
    elements: ordered.map(({ id, version, digest }) => ({
      id,
      version,
      digest,
    })),
    refs: refs.map(ref => ref.sha256),
    activity: shot.activity,
  };
  return {
    ok: true,
    refs: Object.freeze(refs),
    elements: Object.freeze(ordered),
    provenance: Object.freeze({ ...body, digest: contentDigest(body) }),
  };
}

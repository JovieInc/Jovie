import { z } from 'zod';
import type { Kit, KitElementType } from './schema';
import { type CastingBoardSource, loadCastingBoard } from './seed';

export const SHOT_SPEC_PARTS = [
  'character',
  'wardrobe',
  'environment',
  'props',
  'activity',
  'lighting',
] as const;
export type ShotSpecPartName = (typeof SHOT_SPEC_PARTS)[number];

/** Element types each world-coherence part may resolve to. */
export const SHOT_PART_ELEMENT_TYPES: Readonly<
  Record<ShotSpecPartName, readonly KitElementType[]>
> = {
  character: ['model'],
  wardrobe: ['outfit'],
  environment: ['location'],
  props: ['prop', 'brand'],
  activity: ['prop', 'location', 'style'],
  lighting: ['style', 'retouch'],
};

const elementsPartSchema = z
  .object({
    kind: z.literal('elements'),
    elementIds: z.array(z.string().min(1)).min(1),
  })
  .strict();
const nonePartSchema = z.object({ kind: z.literal('none') }).strict();
const askPartSchema = z.object({ kind: z.literal('ask') }).strict();

export const shotSpecPartSchema = z.discriminatedUnion('kind', [
  elementsPartSchema,
  nonePartSchema,
  askPartSchema,
]);
export type ShotSpecPart = z.infer<typeof shotSpecPartSchema>;

const askTextSchema = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .transform(text => text.replaceAll(/\s+/gu, ' '));

export const shotSpecSchema = z
  .object({
    kitId: z.string().min(1),
    parts: z
      .object({
        character: z.discriminatedUnion('kind', [
          elementsPartSchema,
          nonePartSchema,
        ]),
        wardrobe: z.discriminatedUnion('kind', [
          elementsPartSchema,
          nonePartSchema,
        ]),
        environment: z.discriminatedUnion('kind', [
          elementsPartSchema,
          nonePartSchema,
        ]),
        props: z.discriminatedUnion('kind', [
          elementsPartSchema,
          nonePartSchema,
        ]),
        activity: shotSpecPartSchema,
        lighting: z.discriminatedUnion('kind', [
          elementsPartSchema,
          nonePartSchema,
        ]),
      })
      .strict(),
    ask: z
      .object({
        activity: askTextSchema.optional(),
        copy: askTextSchema.optional(),
      })
      .strict(),
  })
  .strict()
  .superRefine((spec, ctx) => {
    if (spec.parts.activity.kind === 'ask' && !spec.ask.activity) {
      ctx.addIssue({
        code: 'custom',
        path: ['ask', 'activity'],
        message: 'activity resolves to the ask, so the ask must describe it',
      });
    }
  });
export type ShotSpec = z.infer<typeof shotSpecSchema>;
export type ShotSpecInput = z.input<typeof shotSpecSchema>;

/**
 * Confirms the canon's world-coherence parts are exactly the parts a ShotSpec
 * carries, so a new canon part cannot be silently dropped.
 */
export function assertWorldCoherenceParts(
  board: CastingBoardSource = loadCastingBoard()
): void {
  const canon = board.generationPolicy.worldCoherence.requiredParts;
  const same =
    canon.length === SHOT_SPEC_PARTS.length &&
    canon.every((part, index) => part === SHOT_SPEC_PARTS[index]);
  if (!same) {
    throw new Error(
      `generationPolicy.worldCoherence.requiredParts (${canon.join(', ')}) no longer matches ShotSpec parts (${SHOT_SPEC_PARTS.join(', ')})`
    );
  }
}

export function buildShotSpec(input: ShotSpecInput): ShotSpec {
  assertWorldCoherenceParts();
  return shotSpecSchema.parse(input);
}

export function partElementIds(part: ShotSpecPart): readonly string[] {
  return part.kind === 'elements' ? part.elementIds : [];
}

export type ResolvedShotElements = Readonly<
  Record<ShotSpecPartName, Kit['elements']>
>;

/** Resolves each part's element ids against the kit, skipping unknown ids. */
export function resolveShotElements(
  kit: Kit,
  spec: ShotSpec
): ResolvedShotElements {
  const byId = new Map(kit.elements.map(element => [element.id, element]));
  return Object.fromEntries(
    SHOT_SPEC_PARTS.map(part => [
      part,
      partElementIds(spec.parts[part]).flatMap(id => {
        const element = byId.get(id);
        return element ? [element] : [];
      }),
    ])
  ) as ResolvedShotElements;
}

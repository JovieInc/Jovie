import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { PickedRef } from './ref-picker';
import type { Kit } from './schema';
import { partElementIds, SHOT_SPEC_PARTS, type ShotSpec } from './shot-spec';

export const generationProvenanceSchema = z
  .object({
    kitId: z.string().min(1),
    elementVersions: z.array(
      z
        .object({
          id: z.string().min(1),
          version: z.number().int().positive(),
        })
        .strict()
    ),
    modelId: z.string().min(1),
    refs: z.array(
      z
        .object({
          url: z.string().min(1),
          elementId: z.string().min(1),
          elementVersion: z.number().int().positive(),
        })
        .strict()
    ),
    seed: z.number().int().nonnegative(),
    promptHash: z.string().regex(/^[a-f0-9]{64}$/u),
  })
  .strict();
export type GenerationProvenance = z.infer<typeof generationProvenanceSchema>;

export function hashPrompt(prompt: string): string {
  return createHash('sha256').update(prompt, 'utf8').digest('hex');
}

/** Records exactly which pinned kit versions, refs and prompt made a shot. */
export function buildGenerationProvenance(input: {
  kit: Kit;
  spec: ShotSpec;
  modelId: string;
  refs: readonly PickedRef[];
  seed: number;
  prompt: string;
}): GenerationProvenance {
  if (input.spec.kitId !== input.kit.id) {
    throw new Error(
      `shot spec targets kit ${input.spec.kitId}, not ${input.kit.id}`
    );
  }
  const used = new Set(
    SHOT_SPEC_PARTS.flatMap(part => partElementIds(input.spec.parts[part]))
  );
  return generationProvenanceSchema.parse({
    kitId: input.kit.id,
    elementVersions: input.kit.elements
      .filter(element => used.has(element.id))
      .map(element => ({ id: element.id, version: element.version }))
      .sort((a, b) => (a.id < b.id ? -1 : 1)),
    modelId: input.modelId,
    refs: input.refs.map(ref => ({
      url: ref.url,
      elementId: ref.elementId,
      elementVersion: ref.elementVersion,
    })),
    seed: input.seed,
    promptHash: hashPrompt(input.prompt),
  });
}

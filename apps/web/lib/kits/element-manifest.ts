import { createHash } from 'node:crypto';
import { z } from 'zod';
import { KIT_ELEMENT_TYPES } from './import-purpose';

/**
 * Stored manifest of one locked kit element version (JOV-17677).
 *
 * `element` has exactly the kit core's element shape (JOV-17674,
 * `kitElementSchema`), so a stored version feeds the kit lock and ref picker
 * unchanged. `lockedAt` and `provenance` are storage facts around it. The
 * manifest is the exact bytes written to the version stack and mirrored in
 * `kit_element_versions.manifest`; serialization is canonical (sorted keys),
 * so its SHA-256 identifies it.
 */

const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);

export const kitCanonicalRefSchema = z
  .object({
    sha256: sha256Schema,
    url: z.url(),
    view: z.string().trim().min(1).max(40),
  })
  .strict();

const cropSchema = z
  .object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() })
  .strict();

export const kitElementManifestSchema = z
  .object({
    element: z
      .object({
        id: z.string().regex(/^[a-z0-9][a-z0-9-]{1,63}$/),
        kind: z.enum(KIT_ELEMENT_TYPES),
        version: z.number().int().positive(),
        name: z.string().min(1).max(80),
        spec: z.string().min(1).max(2000),
        refs: z.array(kitCanonicalRefSchema).min(1).max(16),
        campaignEligible: z.boolean(),
        source: z
          .object({ canon: z.string().min(1), key: z.string().min(1) })
          .strict()
          .nullable(),
      })
      .strict(),
    lockedAt: z.iso.datetime(),
    provenance: z
      .object({
        origin: z.enum(['imported', 'generated', 'canon']),
        originAssetId: z.uuid().nullable(),
        keptShotId: z.uuid().nullable(),
        crop: cropSchema.nullable(),
      })
      .strict(),
  })
  .strict();

export type KitElementManifest = z.infer<typeof kitElementManifestSchema>;
export type KitCanonicalRef = z.infer<typeof kitCanonicalRefSchema>;

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort()
        .map(key => [key, sortKeys((value as Record<string, unknown>)[key])])
    );
  }
  return value;
}

export function serializeKitManifest(manifest: KitElementManifest): string {
  return JSON.stringify(sortKeys(kitElementManifestSchema.parse(manifest)));
}

export function kitManifestSha256(serialized: string): string {
  return createHash('sha256').update(serialized).digest('hex');
}

export type MakeCanonInput = Readonly<{
  /** Latest locked version of the element being promoted into. */
  current: KitElementManifest;
  keptShotId: string;
  keptAssetVersionId: string;
  /** The kept shot, or the crop of it, as the new canonical reference. */
  ref: KitCanonicalRef;
  crop: z.infer<typeof cropSchema> | null;
  lockedAt: Date;
}>;

/**
 * Make-canon: the next locked version of an element whose first canonical
 * reference is the kept shot (or its crop). Earlier references stay, after
 * it, so the element keeps its identity; the 16-reference cap drops the
 * oldest. The current version is never mutated.
 */
export function buildCanonManifest(input: MakeCanonInput): KitElementManifest {
  const current = kitElementManifestSchema.parse(input.current);
  const earlier = current.element.refs.filter(
    r => r.sha256 !== input.ref.sha256
  );
  return kitElementManifestSchema.parse({
    element: {
      ...current.element,
      version: current.element.version + 1,
      refs: [input.ref, ...earlier].slice(0, 16),
    },
    lockedAt: input.lockedAt.toISOString(),
    provenance: {
      origin: 'canon',
      originAssetId: input.keptAssetVersionId,
      keptShotId: input.keptShotId,
      crop: input.crop,
    },
  });
}

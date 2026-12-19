import { z } from 'zod';

export const KIT_ELEMENT_TYPES = [
  'model',
  'outfit',
  'prop',
  'location',
  'style',
  'retouch',
  'brand',
] as const;
export type KitElementType = (typeof KIT_ELEMENT_TYPES)[number];

export const KIT_PURPOSE_TAGS = [
  'style',
  'layout',
  'subject',
  'copy',
  'avoid',
] as const;
export type KitPurposeTag = (typeof KIT_PURPOSE_TAGS)[number];

export const KIT_ELEMENT_SOURCES = ['imported', 'generated'] as const;

const nonEmpty = z.string().trim().min(1);

export const canonicalRefSchema = z
  .object({
    url: z.url(),
    view: nonEmpty,
    sha256: z
      .string()
      .regex(/^[a-f0-9]{64}$/u)
      .optional(),
  })
  .strict();
export type CanonicalRef = z.infer<typeof canonicalRefSchema>;

export const kitElementProvenanceSchema = z
  .object({
    source: z.enum(KIT_ELEMENT_SOURCES),
    originAssetId: nonEmpty,
  })
  .strict();
export type KitElementProvenance = z.infer<typeof kitElementProvenanceSchema>;

export const kitElementSchema = z
  .object({
    id: nonEmpty,
    type: z.enum(KIT_ELEMENT_TYPES),
    version: z.number().int().positive(),
    lockedAt: z.iso.datetime().nullable(),
    canonicalRefs: z.array(canonicalRefSchema),
    spec: z.string(),
    tags: z.array(z.enum(KIT_PURPOSE_TAGS)),
    provenance: kitElementProvenanceSchema,
  })
  .strict()
  .superRefine((element, ctx) => {
    const urls = element.canonicalRefs.map(ref => ref.url);
    if (new Set(urls).size !== urls.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['canonicalRefs'],
        message: 'canonical ref URLs must be unique within an element',
      });
    }
    if (element.lockedAt !== null && !element.spec.trim()) {
      ctx.addIssue({
        code: 'custom',
        path: ['spec'],
        message: 'a locked element needs a spec',
      });
    }
  });
export type KitElement = z.infer<typeof kitElementSchema>;

export const kitSchema = z
  .object({
    id: nonEmpty,
    name: nonEmpty,
    elements: z.array(kitElementSchema),
  })
  .strict()
  .superRefine((kit, ctx) => {
    const ids = kit.elements.map(element => element.id);
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['elements'],
        message: 'a kit pins exactly one version of each element',
      });
    }
    kit.elements.forEach((element, index) => {
      if (element.lockedAt === null) {
        ctx.addIssue({
          code: 'custom',
          path: ['elements', index, 'lockedAt'],
          message: `kit element ${element.id}@${element.version} must be locked before it is pinned`,
        });
      }
    });
  });
export type Kit = z.infer<typeof kitSchema>;

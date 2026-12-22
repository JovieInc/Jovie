import { createHash } from 'node:crypto';
import { z } from 'zod';

export const KIT_ELEMENT_KINDS = [
  'model',
  'outfit',
  'prop',
  'location',
  'style',
  'retouch',
  'brand',
] as const;

export type KitElementKind = (typeof KIT_ELEMENT_KINDS)[number];

/** Kinds whose identity is visual: they cannot lock without canonical reference images. */
export const VISUAL_ELEMENT_KINDS: ReadonlySet<KitElementKind> = new Set([
  'model',
  'outfit',
  'prop',
  'location',
]);

const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/);
export const kitIdSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{1,63}$/);

export const kitRefSchema = z
  .object({
    sha256: sha256Schema,
    url: z.string().url(),
    view: z.string().min(1).max(40).optional(),
  })
  .strict();

export const kitElementSchema = z
  .object({
    id: kitIdSchema,
    kind: z.enum(KIT_ELEMENT_KINDS),
    version: z.number().int().positive(),
    name: z.string().min(1).max(80),
    spec: z.string().min(1).max(2000),
    refs: z.array(kitRefSchema).max(16),
    campaignEligible: z.boolean(),
    source: z
      .object({ canon: z.string().min(1), key: z.string().min(1) })
      .strict()
      .nullable(),
  })
  .strict();

export const kitSchema = z
  .object({
    id: kitIdSchema,
    ownerId: z.string().min(1),
    version: z.number().int().positive(),
    name: z.string().min(1).max(80),
    elements: z.array(kitElementSchema).min(1),
  })
  .strict();

export type KitRef = z.infer<typeof kitRefSchema>;
export type KitElementInput = z.infer<typeof kitElementSchema>;
export type KitInput = z.infer<typeof kitSchema>;

export type LockedKitElement = Readonly<
  Omit<KitElementInput, 'refs'> & { refs: readonly KitRef[]; digest: string }
>;

export type LockedKit = Readonly<
  Omit<KitInput, 'elements'> & {
    elements: readonly LockedKitElement[];
    digest: string;
  }
>;

export type KitPin = Readonly<{
  kitId: string;
  version: number;
  digest: string;
}>;

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

/** Order-independent SHA-256 of a JSON value; the identity of every locked artifact. */
export function contentDigest(value: unknown): string {
  return createHash('sha256')
    .update(canonicalJson(value), 'utf8')
    .digest('hex');
}

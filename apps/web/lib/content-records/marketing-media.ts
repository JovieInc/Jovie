import { z } from 'zod';
import { MARKETING_ASSET_KINDS } from '@/lib/media/marketing-asset/policy';
import type { ContentKindDefinition } from './kind';

/**
 * Marketing photos and art as data (`marketing-media/plates`). Each slot
 * points at an image in Vercel Blob that already passed the upload taste
 * lint (`lib/media/marketing-asset`). Swapping a hero plate, editorial cover,
 * What's new art or release artwork is a publish of a new record version,
 * not a deploy; rollback is the store's normal pointer move.
 */

export const MARKETING_MEDIA_KIND_ID = 'marketing-media';
export const MARKETING_MEDIA_KEY = 'plates';

const BLOB_HOST = /\.public\.blob\.vercel-storage\.com$/u;

const blobUrl = z
  .string()
  .url()
  .refine(value => {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && BLOB_HOST.test(url.hostname);
    } catch {
      return false;
    }
  }, 'Use a public Vercel Blob https URL');

export const marketingMediaAssetSchema = z
  .object({
    kind: z.enum(MARKETING_ASSET_KINDS),
    url: blobUrl,
    alt: z.string().trim().min(1).max(200),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    sha256: z.string().regex(/^[a-f0-9]{64}$/u),
    /** ISO time the upload lint passed; the publish gate requires it. */
    lintedAt: z.string().datetime({ offset: true }),
  })
  .strict();

export type MarketingMediaAsset = z.infer<typeof marketingMediaAssetSchema>;

const slotId = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u)
  .max(60);

export const marketingMediaRecordSchema = z
  .object({
    schemaVersion: z.literal(1),
    slots: z.record(slotId, marketingMediaAssetSchema),
  })
  .strict();

export type MarketingMediaRecord = z.infer<typeof marketingMediaRecordSchema>;

export const MARKETING_MEDIA_KIND: ContentKindDefinition<MarketingMediaRecord> =
  {
    kind: MARKETING_MEDIA_KIND_ID,
    schemaVersion: 1,
    schema: marketingMediaRecordSchema,
    keys: [MARKETING_MEDIA_KEY],
    defaultRecord: () => ({ schemaVersion: 1, slots: {} }),
    // Images are referenced from many pages; revalidate the layout tree.
    livePaths: () => ['/'],
  };

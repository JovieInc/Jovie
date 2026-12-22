import 'server-only';
import { z } from 'zod';

/** Vercel Blob store settings, merged into ServerEnvSchema. */
export const blobServerEnvSchema = z.object({
  // Vercel Blob — production/preview authenticate via OIDC
  // (VERCEL_OIDC_TOKEN + BLOB_STORE_ID); the static token is the local-dev
  // fallback only.
  BLOB_READ_WRITE_TOKEN: z.string().optional(),
  BLOB_STORE_ID: z.string().optional(),
  BLOB_WEBHOOK_PUBLIC_KEY: z.string().optional(),
  // Private Blob store for Studio takes, separate from the public store above.
  // Same shape: OIDC plus the store id when deployed, static token locally.
  TELEPROMPTER_BLOB_READ_WRITE_TOKEN: z.string().optional(),
  TELEPROMPTER_BLOB_STORE_ID: z.string().optional(),
  TELEPROMPTER_BLOB_WEBHOOK_PUBLIC_KEY: z.string().optional(),
});

import 'server-only';
import { z } from 'zod';

/** File storage settings, merged into ServerEnvSchema. */
export const storageServerEnvSchema = z.object({
  // Vercel Blob — production/preview authenticate via OIDC
  // (VERCEL_OIDC_TOKEN + BLOB_STORE_ID); the static token is the local-dev
  // fallback only.
  BLOB_READ_WRITE_TOKEN: z.string().optional(),
  BLOB_STORE_ID: z.string().optional(),
  BLOB_WEBHOOK_PUBLIC_KEY: z.string().optional(),
  // Dedicated credential for verified private storage only.
  PRIVATE_BLOB_READ_WRITE_TOKEN: z.string().optional(),
  // Private Cloudflare R2 bucket for Studio takes. The key reaches only this
  // bucket. Takes refuse to upload while any of the four is missing.
  TELEPROMPTER_R2_ENDPOINT: z.string().optional(),
  TELEPROMPTER_R2_BUCKET: z.string().optional(),
  TELEPROMPTER_R2_ACCESS_KEY_ID: z.string().optional(),
  TELEPROMPTER_R2_SECRET_ACCESS_KEY: z.string().optional(),
});

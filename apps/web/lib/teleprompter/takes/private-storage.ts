import 'server-only';

import { put } from '@vercel/blob';
import { getVercelOidcToken } from '@vercel/oidc';
import { env } from '@/lib/env-server';
import { TeleprompterTakeError } from './errors';

/**
 * Takes are private video, so they live in their own private Blob store, never
 * in the shared public one that `lib/blob-config.ts` serves images from.
 *
 * Every Blob call for takes must pass these options. They always name the
 * store, because the SDK falls back to the shared store's credentials when a
 * call carries none.
 */
export type TakeBlobOptions =
  | { readonly token: string }
  | { readonly oidcToken: string; readonly storeId: string };

/** Outside the takes prefix, so listings and usage counts never see it. */
const ACCESS_CHECK_PATH = 'jovie/teleprompter/private-access-check.txt';
const PRIVATE_BLOB_HOST_SUFFIX = '.private.blob.vercel-storage.com';

/** A store's access mode is fixed when it is created, so one pass is enough. */
let verifiedPrivateStore: string | null = null;

function readSettings() {
  const token = env.TELEPROMPTER_BLOB_READ_WRITE_TOKEN?.trim();
  const storeId = env.TELEPROMPTER_BLOB_STORE_ID?.trim();
  const webhookPublicKey = env.TELEPROMPTER_BLOB_WEBHOOK_PUBLIC_KEY?.trim();
  if (!webhookPublicKey || !(token || storeId)) return null;
  return { token, storeId, webhookPublicKey };
}

function requireSettings() {
  const settings = readSettings();
  if (!settings) {
    throw new TeleprompterTakeError('take-private-storage-not-configured', 503);
  }
  return settings;
}

export function isTakeStorageConfigured(): boolean {
  return readSettings() !== null;
}

/** Verifies upload callbacks sent by the private store. */
export function getTakeWebhookPublicKey(): string {
  return requireSettings().webhookPublicKey;
}

export async function getTakeBlobOptions(): Promise<TakeBlobOptions> {
  const { token, storeId } = requireSettings();
  if (token) return { token };
  const oidcToken = await getVercelOidcToken().catch((error: unknown) => {
    throw new TeleprompterTakeError(
      'take-private-storage-auth-unavailable',
      503,
      { cause: error }
    );
  });
  if (!oidcToken || !storeId) {
    throw new TeleprompterTakeError(
      'take-private-storage-auth-unavailable',
      503
    );
  }
  return { oidcToken, storeId };
}

/**
 * Proves the store is private before anyone gets an upload URL for it. The
 * store's own access mode decides who can read a file, not the upload request,
 * so a small server write settles it first: only a private store accepts one.
 */
export async function requirePrivateTakeStorage(): Promise<TakeBlobOptions> {
  const options = await getTakeBlobOptions();
  const store = 'token' in options ? options.token : options.storeId;
  if (verifiedPrivateStore === store) return options;

  let host: string;
  try {
    const written = await put(ACCESS_CHECK_PATH, 'private', {
      access: 'private',
      contentType: 'text/plain',
      addRandomSuffix: false,
      allowOverwrite: true,
      cacheControlMaxAge: 60,
      ...options,
    });
    host = new URL(written.url).hostname;
  } catch (error) {
    throw new TeleprompterTakeError('take-private-storage-unverified', 503, {
      cause: error,
    });
  }
  if (!host.endsWith(PRIVATE_BLOB_HOST_SUFFIX)) {
    throw new TeleprompterTakeError('take-private-storage-not-private', 503);
  }
  verifiedPrivateStore = store;
  return options;
}

/** Test-only reset for the per-process verification result. */
export function resetPrivateTakeStorageForTests(): void {
  verifiedPrivateStore = null;
}

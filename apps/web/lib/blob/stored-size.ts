import 'server-only';

import { BlobNotFoundError, head } from '@vercel/blob';
import { getBlobCommandOptions } from '@/lib/blob-config';

/**
 * Reads an upload's real size from storage. Null when nothing is stored at
 * exactly this pathname; `size` is null when storage does not report one.
 */
export async function readStoredSize(
  pathname: string
): Promise<{ size: number | null } | null> {
  try {
    const stored = await head(pathname, getBlobCommandOptions());
    if (stored.pathname !== pathname) return null;
    return { size: Number.isSafeInteger(stored.size) ? stored.size : null };
  } catch (error) {
    if (error instanceof BlobNotFoundError) return null;
    throw error;
  }
}

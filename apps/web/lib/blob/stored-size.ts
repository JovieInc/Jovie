import 'server-only';

import { BlobNotFoundError, head } from '@vercel/blob';

/**
 * Reads an upload's real size from storage. Null when nothing is stored at
 * exactly this pathname in the store the options name; `size` is null when
 * storage does not report one.
 */
export async function readStoredSize(
  pathname: string,
  options: NonNullable<Parameters<typeof head>[1]>
): Promise<{ size: number | null } | null> {
  try {
    const stored = await head(pathname, options);
    if (stored.pathname !== pathname) return null;
    return { size: Number.isSafeInteger(stored.size) ? stored.size : null };
  } catch (error) {
    if (error instanceof BlobNotFoundError) return null;
    throw error;
  }
}

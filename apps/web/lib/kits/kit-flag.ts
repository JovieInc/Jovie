import 'server-only';

import { isAdmin } from '@/lib/admin/roles';
import { isCodeFlagEnabled } from '@/lib/flags/code-flags';

/**
 * Kit library release gate (JOV-17677, canon/release-flags.json). Staff
 * (admins) get it first; `FEATURE_KIT_LIBRARY=true` opens it to every creator.
 * A failed staff lookup fails closed.
 */
export async function isKitLibraryEnabled(userId: string): Promise<boolean> {
  if (isCodeFlagEnabled('KIT_LIBRARY')) return true;
  try {
    return await isAdmin(userId);
  } catch {
    return false;
  }
}

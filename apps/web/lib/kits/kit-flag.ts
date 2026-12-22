import 'server-only';

import { getAppFlagValue } from '@/lib/flags/server';

/**
 * Kit library release gate (JOV-17677). `KIT_LIBRARY` is off for creators and
 * on for staff first. Flag-evaluation failure fails closed.
 */
export async function isKitLibraryEnabled(userId: string): Promise<boolean> {
  try {
    return await getAppFlagValue('KIT_LIBRARY', { userId });
  } catch {
    return false;
  }
}

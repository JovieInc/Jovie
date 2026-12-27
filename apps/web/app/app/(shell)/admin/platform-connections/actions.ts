'use server';

import { eq } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { APP_ROUTES } from '@/constants/routes';
import { setPlaylistSpotifyClerkUserId } from '@/lib/admin/platform-connections';
import { isAdmin as checkAdminRole } from '@/lib/admin/roles';
import { getCachedAuth } from '@/lib/auth/cached';
import { db } from '@/lib/db';
import { adminAuditLog } from '@/lib/db/schema/admin';
import { users } from '@/lib/db/schema/auth';
import { captureError } from '@/lib/error-tracking';
import { assertOviePrivacyUnlocked } from '@/lib/ovie/privacy-lock/server';

type ActionState =
  | {
      readonly success: true;
      readonly message: string;
    }
  | { readonly success: false; readonly message: string };

function actionErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

async function requireAdminUserId(): Promise<string> {
  const { userId } = await getCachedAuth({ session: 'fresh' });
  if (!userId || !(await checkAdminRole(userId))) {
    throw new Error('Unauthorized');
  }
  await assertOviePrivacyUnlocked();
  return userId;
}

async function getAppUserId(userId: string): Promise<string | null> {
  const [user] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return user?.id ?? null;
}

async function writeAuditLog(
  userId: string,
  action: string,
  metadata: Record<string, unknown> = {}
): Promise<void> {
  const appUserId = await getAppUserId(userId);
  if (!appUserId) {
    captureError('[Admin Audit] User mapping not found', null, {
      userId,
      action,
      metadata,
    });
    return;
  }

  await db.insert(adminAuditLog).values({
    adminUserId: appUserId,
    action,
    metadata,
  });
}

export async function setCurrentAdminAsPlaylistSpotifyPublisher(): Promise<ActionState> {
  try {
    const userId = await requireAdminUserId();
    await setPlaylistSpotifyClerkUserId({
      clerkUserId: userId,
      updatedByUserId: userId,
    });
    await writeAuditLog(userId, 'playlist_spotify_publisher_updated', {
      source: 'current_admin',
    });
    revalidatePath(APP_ROUTES.ADMIN_PLATFORM_CONNECTIONS);
    return { success: true, message: 'Spotify publisher updated.' };
  } catch (error) {
    captureError('[Admin Platform Connections] Publisher update failed', error);
    return {
      success: false,
      message: actionErrorMessage(error, 'Spotify publisher update failed.'),
    };
  }
}

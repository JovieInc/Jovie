import { eq } from 'drizzle-orm';
import { db } from '@/lib/db';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { isJovieMetaPixelHandle } from '@/lib/profile-meta-pixel';
import { logger } from '@/lib/utils/logger';

/**
 * Whether fan events from this profile may go to Jovie's own Meta account:
 * only for pages Jovie owns (JOV-17941). An unknown handle never qualifies,
 * and a failed lookup never blocks the artist's own forwarding.
 */
export async function isJovieMetaProfile(profileId: string): Promise<boolean> {
  try {
    const [row] = await db
      .select({ handle: creatorProfiles.usernameNormalized })
      .from(creatorProfiles)
      .where(eq(creatorProfiles.id, profileId))
      .limit(1);
    return row?.handle ? isJovieMetaPixelHandle(row.handle) : false;
  } catch (error) {
    logger.warn('[Pixel Forwarding] Handle lookup failed; not sent to Jovie', {
      profileId,
      error: error instanceof Error ? error.message : 'unknown',
    });
    return false;
  }
}

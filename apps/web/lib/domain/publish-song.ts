'use server';

import { and, sql as drizzleSql, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { withDbSessionTx } from '@/lib/auth/session';
import { invalidateReleaseCaches } from '@/lib/cache/releases';
import { getAuthenticatedProfile } from '@/lib/db/queries/shared';
import { discogReleases } from '@/lib/db/schema/content';
import { libraryAssetApprovalStatuses } from '@/lib/db/schema/library';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { releaseInstant, releaseZone } from '@/lib/discography/release-time';
import { buildSmartLinkPath } from '@/lib/discography/utils';

const song = z.object({
  id: z.uuid(),
  profileId: z.uuid(),
  date: z.iso.date(),
  zone: z.string().max(100),
});

export async function publishSong(input: z.infer<typeof song>) {
  const { id, profileId, date, zone } = song.parse(input);
  const timeZone = releaseZone(zone);
  const saved = await withDbSessionTx(async (tx, userId) => {
    const owner = await getAuthenticatedProfile(tx, profileId, userId);
    if (!owner) throw new Error('Unauthorized');
    const [profile] = await tx
      .select({ isPublic: creatorProfiles.isPublic })
      .from(creatorProfiles)
      .where(eq(creatorProfiles.id, profileId));
    if (!profile?.isPublic) throw new Error('A public profile is required');
    if (releaseInstant(date, timeZone).getTime() <= Date.now())
      throw new Error('Choose a future date');
    const [published] = await tx
      .update(discogReleases)
      .set({
        status: 'scheduled',
        releaseDate: new Date(date),
        metadata: drizzleSql`coalesce(${discogReleases.metadata}, '{}'::jsonb) || ${JSON.stringify({ songCountdown: true, releaseTimeZone: timeZone })}::jsonb`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(discogReleases.id, id),
          eq(discogReleases.creatorProfileId, profileId),
          eq(discogReleases.status, 'draft'),
          eq(discogReleases.sourceType, 'manual'),
          eq(discogReleases.releaseType, 'single'),
          isNull(discogReleases.deletedAt),
          isNull(discogReleases.revealDate),
          drizzleSql`NULLIF(BTRIM(${discogReleases.title}), '') IS NOT NULL`,
          drizzleSql`NULLIF(BTRIM(${discogReleases.artworkUrl}), '') IS NOT NULL`
        )
      )
      .returning({ slug: discogReleases.slug });
    if (!published) throw new Error('Missing draft or cover');
    await tx
      .insert(libraryAssetApprovalStatuses)
      .values({
        creatorProfileId: profileId,
        assetId: id,
        itemKind: 'release',
        approvalStatus: 'approved',
        profileVisibility: 'visible',
      })
      .onConflictDoUpdate({
        target: [
          libraryAssetApprovalStatuses.creatorProfileId,
          libraryAssetApprovalStatuses.assetId,
        ],
        set: {
          approvalStatus: 'approved',
          profileVisibility: 'visible',
          updatedAt: new Date(),
        },
      });
    return {
      userId,
      path: buildSmartLinkPath(owner.usernameNormalized, published.slug),
    };
  });
  invalidateReleaseCaches(saved.userId, profileId);
  return saved.path;
}

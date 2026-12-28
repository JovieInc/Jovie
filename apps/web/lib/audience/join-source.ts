import { and, sql as drizzleSql, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db';
import { audienceSourceLinks } from '@/lib/db/schema/analytics';
import { discogReleases } from '@/lib/db/schema/content';

const releaseIdSchema = z.uuid();
const linkCodeSchema = z.string().regex(/^[a-z0-9_-]{1,40}$/);

/**
 * The song and tracked link a fan joined through, as insert values. Both come
 * from the browser, so the insert itself looks them up under this artist: an
 * unknown or foreign value saves nothing and never blocks the sign-up.
 */
export function joinSourceValues(
  artistId: string,
  context: Record<string, unknown> | undefined
) {
  const release = releaseIdSchema.safeParse(context?.release_id);
  const code = linkCodeSchema.safeParse(context?.source_link_code);
  const ownRelease = release.success
    ? and(
        eq(discogReleases.id, release.data),
        eq(discogReleases.creatorProfileId, artistId)
      )
    : undefined;
  return {
    sourceObjectType: ownRelease
      ? drizzleSql<string>`(${db
          .select({ type: drizzleSql`'release'::text` })
          .from(discogReleases)
          .where(ownRelease)})`
      : null,
    sourceObjectId: ownRelease
      ? drizzleSql<string>`(${db
          .select({ id: discogReleases.id })
          .from(discogReleases)
          .where(ownRelease)})`
      : null,
    sourceLinkId: code.success
      ? drizzleSql<string>`(${db
          .select({ id: audienceSourceLinks.id })
          .from(audienceSourceLinks)
          .where(
            and(
              eq(audienceSourceLinks.code, code.data),
              eq(audienceSourceLinks.creatorProfileId, artistId)
            )
          )})`
      : null,
  };
}

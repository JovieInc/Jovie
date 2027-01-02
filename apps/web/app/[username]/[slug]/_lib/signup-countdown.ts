import { and, sql as drizzleSql, eq } from 'drizzle-orm';
import { cache } from 'react';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { releaseInstant } from '@/lib/discography/release-time';
import {
  ORDINARY_RUN_PUBLICATION_ALLOWED_SQL,
  SIGNUP_WALK_SCOPE_SQL,
} from '@/lib/profile/ordinary-run-publication';
import {
  isPrivateLaunchFixtureHandle,
  PRIVATE_LAUNCH_FIXTURE,
} from '@/lib/synthetic/private-launch-fixture';
import { creatorColumns, fetchContentBySlug, rehydrateContent } from './data';

// Direct countdown requests only. Neither the grant nor its content may
// come from a shared cache. Both the account and the release must be public.
export const getSignupWalkCountdown = cache(
  async (handle: string, slug: string) => {
    if (isPrivateLaunchFixtureHandle(handle)) return null;
    const [creator] = await db
      .select(creatorColumns)
      .from(creatorProfiles)
      .innerJoin(users, eq(users.id, creatorProfiles.userId))
      .where(
        and(
          eq(creatorProfiles.usernameNormalized, handle),
          eq(creatorProfiles.isPublic, true),
          drizzleSql.raw(SIGNUP_WALK_SCOPE_SQL),
          drizzleSql.raw(ORDINARY_RUN_PUBLICATION_ALLOWED_SQL)
        )
      )
      .limit(1);
    if (!creator || creator.id === PRIVATE_LAUNCH_FIXTURE.profileId)
      return null;
    const row = await fetchContentBySlug(creator.id, slug);
    if (row?.type !== 'release' || row.slug !== slug) return null;
    const content = rehydrateContent(row);
    if (
      !content.releaseDate ||
      releaseInstant(content.releaseDate, content.releaseTimeZone).getTime() <=
        Date.now()
    )
      return null;
    return { creator, content };
  }
);

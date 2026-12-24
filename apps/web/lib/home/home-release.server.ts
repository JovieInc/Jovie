import 'server-only';

import {
  and,
  asc,
  desc,
  sql as drizzleSql,
  eq,
  gt,
  isNull,
  lte,
  ne,
  notInArray,
  or,
} from 'drizzle-orm';
import { db } from '@/lib/db';
import { discogReleases } from '@/lib/db/schema/content';
import { tasks } from '@/lib/db/schema/tasks';
import { visibleTaskCondition } from '@/lib/release-tasks/launch-task-visibility';
import { logger } from '@/lib/utils/logger';
import {
  type HomeLeadRelease,
  type HomeReleaseLead,
  UNKNOWN_HOME_RELEASE_LEAD,
} from './home-release-types';

const LEAD_RELEASE_SELECTION = {
  id: discogReleases.id,
  title: discogReleases.title,
  artworkUrl: discogReleases.artworkUrl,
  releaseDate: discogReleases.releaseDate,
} as const;

type LeadReleaseRow = {
  readonly id: string;
  readonly title: string;
  readonly artworkUrl: string | null;
  readonly releaseDate: Date | null;
};

async function loadNextStepTitle(
  profileId: string,
  releaseId: string
): Promise<string | null> {
  const [task] = await db
    .select({ title: tasks.title })
    .from(tasks)
    .where(
      and(
        eq(tasks.creatorProfileId, profileId),
        eq(tasks.releaseId, releaseId),
        eq(tasks.assigneeKind, 'human'),
        notInArray(tasks.status, ['backlog', 'done', 'cancelled']),
        isNull(tasks.deletedAt),
        isNull(tasks.archivedAt),
        visibleTaskCondition()
      )
    )
    .orderBy(asc(tasks.position))
    .limit(1);
  const title = task?.title.trim();
  return title ? title : null;
}

async function toLeadRelease(
  profileId: string,
  row: LeadReleaseRow,
  upcoming: boolean
): Promise<HomeLeadRelease> {
  return {
    id: row.id,
    title: row.title,
    artworkUrl: row.artworkUrl?.trim() ? row.artworkUrl : null,
    releaseDate: row.releaseDate?.toISOString() ?? null,
    upcoming,
    nextStepTitle: upcoming
      ? await loadNextStepTitle(profileId, row.id).catch(error => {
          logger.error('[home] next step read failed', error);
          return null;
        })
      : null,
  };
}

/**
 * The release Home leads with: the next one coming out, or else the newest
 * one already out. Music videos and archived rows never lead.
 */
export async function loadHomeReleaseLead(
  profileId: string,
  now: Date = new Date()
): Promise<HomeReleaseLead> {
  const owned = and(
    eq(discogReleases.creatorProfileId, profileId),
    isNull(discogReleases.deletedAt),
    ne(discogReleases.releaseType, 'music_video')
  );

  try {
    const [next] = await db
      .select(LEAD_RELEASE_SELECTION)
      .from(discogReleases)
      .where(and(owned, gt(discogReleases.releaseDate, now)))
      .orderBy(asc(discogReleases.releaseDate), asc(discogReleases.id))
      .limit(1);
    if (next) {
      return {
        availability: 'available',
        release: await toLeadRelease(profileId, next, true),
      };
    }

    const [newest] = await db
      .select(LEAD_RELEASE_SELECTION)
      .from(discogReleases)
      .where(
        and(
          owned,
          ne(discogReleases.status, 'draft'),
          or(
            lte(discogReleases.releaseDate, now),
            and(
              isNull(discogReleases.releaseDate),
              eq(discogReleases.status, 'released')
            )
          )
        )
      )
      .orderBy(
        drizzleSql`${discogReleases.releaseDate} DESC NULLS LAST`,
        desc(discogReleases.id)
      )
      .limit(1);

    return {
      availability: 'available',
      release: newest ? await toLeadRelease(profileId, newest, false) : null,
    };
  } catch (error) {
    logger.error('[home] lead release read failed', error);
    return UNKNOWN_HOME_RELEASE_LEAD;
  }
}

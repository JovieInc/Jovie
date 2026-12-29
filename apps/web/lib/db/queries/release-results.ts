import 'server-only';
import { sql as drizzleSql } from 'drizzle-orm';
import { db } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { discogReleases } from '@/lib/db/schema/content';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { recipientPreferences } from '@/lib/db/schema/recipient-preferences';
import { sqlTimestamp } from '@/lib/db/sql-helpers';
import { STREAMING_DSP_KEYS } from '@/lib/dsp-registry';
import type { ReleaseResults } from '@/types/analytics';
import { releaseClickRows } from './analytics';

// Catalog dates are calendar labels. Convert each midnight independently
// because an artist's launch week can include a DST transition.
export async function getReleaseResults(
  profileId: string,
  releaseId: string,
  now = new Date()
): Promise<ReleaseResults | null> {
  const instant = sqlTimestamp(now);
  const { rows } = await db.execute<{
    zone: string;
    day: number;
    provider: string | null;
    taps: number | null;
  }>(drizzleSql`
    with launch as (
      select ${discogReleases.releaseDate}::date as launched,
             coalesce(${recipientPreferences.timezone}, 'UTC') as zone
      from ${discogReleases}
      join ${creatorProfiles} on ${creatorProfiles.id} = ${discogReleases.creatorProfileId}
      left join ${users} on ${users.id} = ${creatorProfiles.userId}
      left join ${recipientPreferences} on ${recipientPreferences.betterAuthUserId} = ${users.betterAuthUserId}
      where ${discogReleases.id} = ${releaseId}
        and ${discogReleases.creatorProfileId} = ${profileId}
        and ${discogReleases.deletedAt} is null
        and ${discogReleases.releaseDate} is not null
    )
    select zone, (${instant} at time zone 'UTC' at time zone zone)::date - launched as day,
           results.provider, results.taps
    from launch left join lateral (
      select events.metadata ->> 'provider' as provider, count(*)::int as taps
      from (${releaseClickRows(profileId, releaseId)}) events
      where events.is_bot = false
        and events.created_at >= (launched::timestamp at time zone zone at time zone 'UTC')
        and events.created_at < least(${instant}, (launched + 8)::timestamp at time zone zone at time zone 'UTC')
        and events.link_type = 'listen'
        and events.metadata ->> 'source' = 'link'
        and events.metadata ->> 'provider' is not null
      group by 1
    ) results on true
  `);
  const first = rows[0];
  if (!first || first.day < 0) return null;
  return {
    timeZone: first.zone,
    throughDay: Math.min(7, first.day),
    complete: first.day >= 8,
    taps: rows.flatMap(({ provider, taps }) =>
      provider && taps && STREAMING_DSP_KEYS.includes(provider)
        ? [{ provider, taps }]
        : []
    ),
  };
}

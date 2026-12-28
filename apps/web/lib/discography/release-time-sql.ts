import { sql as drizzleSql } from 'drizzle-orm';
import { discogReleases } from '@/lib/db/schema/content';
import { DEFAULT_RELEASE_ZONE } from './release-time';

const decodeInstant = (value: string) => new Date(value);

export function releaseInstantSql(
  column:
    | typeof discogReleases.releaseDate
    | typeof discogReleases.revealDate = discogReleases.releaseDate
) {
  return drizzleSql<Date>`(${column}::date::timestamp AT TIME ZONE COALESCE(
    ${discogReleases.metadata}->>'releaseTimeZone', ${DEFAULT_RELEASE_ZONE}
  ))`;
}

export function releaseInstantSelection() {
  return releaseInstantSql().mapWith(decodeInstant);
}

import 'server-only';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { publicReleaseUrl } from '@/lib/agent/public-catalog';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';
import {
  discogRecordings,
  discogReleases,
  discogReleaseTracks,
} from '@/lib/db/schema/content';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import {
  matchOldLink,
  type OldLinkMatch,
  type OldLinkRejectReason,
  parseOldLinkCsv,
  type ReleaseForOldLinks,
} from './old-links';

export interface OldLinkPlan {
  readonly matches: readonly OldLinkMatch[];
  readonly rejected: readonly {
    readonly line: number;
    readonly reason: OldLinkRejectReason;
  }[];
  readonly duplicateRowCount: number;
  readonly matchedCount: number;
}

/** Reads the artist's released catalog and pairs it with their old links. */
export async function planOldLinks(input: {
  readonly creatorProfileId: string;
  readonly actorUserId: string;
  readonly csvText: string;
}): Promise<OldLinkPlan> {
  const { links, rejected, duplicateRowCount } = parseOldLinkCsv(input.csvText);
  const { profile, rows } = await runAtomicDbOperation(
    async tx => {
      const [owner] = await tx
        .select({
          username: creatorProfiles.username,
          displayName: creatorProfiles.displayName,
        })
        .from(creatorProfiles)
        .where(eq(creatorProfiles.id, input.creatorProfileId))
        .limit(1);
      return {
        profile: owner,
        rows: await tx
          .select({
            id: discogReleases.id,
            title: discogReleases.title,
            slug: discogReleases.slug,
            upc: discogReleases.upc,
            isrc: discogRecordings.isrc,
          })
          .from(discogReleases)
          .leftJoin(
            discogReleaseTracks,
            eq(discogReleaseTracks.releaseId, discogReleases.id)
          )
          .leftJoin(
            discogRecordings,
            eq(discogRecordings.id, discogReleaseTracks.recordingId)
          )
          .where(
            and(
              eq(discogReleases.creatorProfileId, input.creatorProfileId),
              eq(discogReleases.status, 'released'),
              isNull(discogReleases.deletedAt)
            )
          )
          .orderBy(desc(discogReleases.releaseDate), discogReleases.id),
      };
    },
    { actorId: input.actorUserId, retry: 'serialization' }
  );
  if (!profile) throw new Error('Profile disappeared during old link matching');

  const releases = new Map<string, ReleaseForOldLinks & { isrcs: string[] }>();
  for (const row of rows) {
    const release = releases.get(row.id) ?? {
      id: row.id,
      title: row.title,
      upc: row.upc,
      isrcs: [] as string[],
      jovieUrl: publicReleaseUrl(profile.username, row.slug),
    };
    if (row.isrc) release.isrcs.push(row.isrc);
    releases.set(row.id, release);
  }
  const catalog = [...releases.values()];
  const artistNames = [profile.displayName, profile.username].filter(
    name => name !== null
  );
  const matches = links.map(link => matchOldLink(link, catalog, artistNames));
  return {
    matches,
    rejected,
    duplicateRowCount,
    matchedCount: matches.filter(match => match.jovieUrl).length,
  };
}

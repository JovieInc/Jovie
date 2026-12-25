import 'server-only';
import {
  and,
  asc,
  desc,
  sql as drizzleSql,
  eq,
  inArray,
  isNull,
} from 'drizzle-orm';
import { db } from '@/lib/db';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';
import {
  discogRecordings,
  discogReleases,
  discogReleaseTracks,
} from '@/lib/db/schema/content';
import {
  creatorVideoPlacementImports,
  creatorVideoPlacementSnapshots,
  creatorVideoPlacements,
} from '@/lib/db/schema/library-creator-placements';
import { matchPlacementSong, type PlacementRecordingCandidate } from './match';
import {
  parseThematicCsv,
  THEMATIC_SOURCE,
  type ThematicParseResult,
  type ThematicPlacementRow,
} from './thematic-csv';
import type {
  PlacementImportPreview,
  PlacementImportResult,
  RecordingVideoPlacements,
  ReleaseVideoPlacementsView,
} from './types';

const WRITE_CHUNK = 500;
const MAX_LISTED_PLACEMENTS = 2_000;

export class PlacementImportError extends Error {
  readonly code: 'invalid_mapping' | 'invalid_observed_at' | 'empty';
  constructor(code: PlacementImportError['code'], message: string) {
    super(message);
    this.name = 'PlacementImportError';
    this.code = code;
  }
}

function chunks<T>(items: readonly T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += WRITE_CHUNK) {
    out.push(items.slice(i, i + WRITE_CHUNK));
  }
  return out;
}

function countRejected(parsed: ThematicParseResult) {
  const counts: PlacementImportPreview['rejected'] = {};
  for (const { reason } of parsed.rejected) {
    counts[reason] = (counts[reason] ?? 0) + 1;
  }
  return counts;
}

async function listProfileRecordings(
  creatorProfileId: string
): Promise<PlacementRecordingCandidate[]> {
  return db
    .select({
      id: discogRecordings.id,
      title: discogRecordings.title,
      isrc: discogRecordings.isrc,
    })
    .from(discogRecordings)
    .where(eq(discogRecordings.creatorProfileId, creatorProfileId))
    .orderBy(asc(discogRecordings.title));
}

export async function previewThematicPlacementImport(input: {
  readonly creatorProfileId: string;
  readonly csvText: string;
}): Promise<PlacementImportPreview> {
  const parsed = parseThematicCsv(input.csvText);
  const recordings = await listProfileRecordings(input.creatorProfileId);
  const songs = new Map<
    string,
    { row: ThematicPlacementRow; rows: number; videos: Set<string> }
  >();
  for (const row of parsed.rows) {
    const song = songs.get(row.songKey) ?? {
      row,
      rows: 0,
      videos: new Set<string>(),
    };
    song.rows += 1;
    song.videos.add(row.videoId);
    songs.set(row.songKey, song);
  }
  return {
    totalRowCount: parsed.totalRowCount,
    placementRowCount: parsed.rows.length,
    uniqueVideoCount: new Set(parsed.rows.map(row => row.videoId)).size,
    duplicateRowCount: parsed.duplicateRowCount,
    rejected: countRejected(parsed),
    songs: [...songs.entries()].map(([songKey, song]) => {
      const match = matchPlacementSong(
        { title: song.row.songTitle, isrc: song.row.isrc },
        recordings
      );
      return {
        songKey,
        songTitle: song.row.songTitle,
        artist: song.row.artist,
        isrc: song.row.isrc,
        rowCount: song.rows,
        uniqueVideoCount: song.videos.size,
        match: match.kind,
        suggestedRecordingId: match.suggestedRecordingId,
        candidateRecordingIds: match.candidateRecordingIds,
      };
    }),
    recordings,
  };
}

interface PlacementDraft {
  recordingId: string;
  row: ThematicPlacementRow;
  firstObservedAt: Date;
  lastObservedAt: Date;
  observations: Map<string, number | null>;
}

/** Collapses mapped rows to one draft per recording + video identity. */
export function buildPlacementDrafts(
  rows: readonly ThematicPlacementRow[],
  mappings: ReadonlyMap<string, string>,
  importObservedAt: Date
): { drafts: PlacementDraft[]; unmatchedRowCount: number } {
  const drafts = new Map<string, PlacementDraft>();
  let unmatchedRowCount = 0;
  for (const row of rows) {
    const recordingId = mappings.get(row.songKey);
    if (!recordingId) {
      unmatchedRowCount += 1;
      continue;
    }
    const observedAt = row.observedAt
      ? new Date(row.observedAt)
      : importObservedAt;
    const key = `${recordingId}\u0000${row.videoId}`;
    const draft = drafts.get(key);
    if (!draft) {
      drafts.set(key, {
        recordingId,
        row,
        firstObservedAt: observedAt,
        lastObservedAt: observedAt,
        observations: new Map([[observedAt.toISOString(), row.viewCount]]),
      });
      continue;
    }
    if (observedAt >= draft.lastObservedAt) {
      draft.row = row;
      draft.lastObservedAt = observedAt;
    }
    if (observedAt < draft.firstObservedAt) draft.firstObservedAt = observedAt;
    const prior = draft.observations.get(observedAt.toISOString());
    draft.observations.set(
      observedAt.toISOString(),
      prior == null ? row.viewCount : Math.max(prior, row.viewCount ?? 0)
    );
  }
  return { drafts: [...drafts.values()], unmatchedRowCount };
}

export async function importThematicPlacements(input: {
  readonly creatorProfileId: string;
  readonly actorUserId: string;
  readonly csvText: string;
  readonly observedAt: Date;
  readonly mappings: Readonly<Record<string, string>>;
}): Promise<PlacementImportResult> {
  const now = Date.now();
  const observedAtMs = input.observedAt.getTime();
  if (
    Number.isNaN(observedAtMs) ||
    observedAtMs > now + 86_400_000 ||
    input.observedAt.getUTCFullYear() < 2005
  ) {
    throw new PlacementImportError(
      'invalid_observed_at',
      'Observation date must be a real date that is not in the future'
    );
  }
  const parsed = parseThematicCsv(input.csvText);
  const mappings = new Map(Object.entries(input.mappings));
  const { drafts, unmatchedRowCount } = buildPlacementDrafts(
    parsed.rows,
    mappings,
    input.observedAt
  );
  if (drafts.length === 0) {
    throw new PlacementImportError('empty', 'No confirmed songs to import');
  }
  const recordingIds = [...new Set(mappings.values())];

  return runAtomicDbOperation(
    async tx => {
      const owned = await tx
        .select({ id: discogRecordings.id })
        .from(discogRecordings)
        .where(
          and(
            eq(discogRecordings.creatorProfileId, input.creatorProfileId),
            inArray(discogRecordings.id, recordingIds)
          )
        );
      if (owned.length !== recordingIds.length) {
        throw new PlacementImportError(
          'invalid_mapping',
          'A confirmed song points at a recording outside this workspace'
        );
      }
      const [batch] = await tx
        .insert(creatorVideoPlacementImports)
        .values({
          creatorProfileId: input.creatorProfileId,
          source: THEMATIC_SOURCE,
          sourceFormat: 'csv',
          observedAt: input.observedAt,
          rowCount: parsed.totalRowCount,
          importedRowCount: parsed.rows.length - unmatchedRowCount,
          unmatchedRowCount,
          rejectedRowCount: parsed.rejected.length,
          importedByUserId: input.actorUserId,
        })
        .returning({ id: creatorVideoPlacementImports.id });
      if (!batch) throw new Error('Placement import was not recorded');

      const placementIds = new Map<string, string>();
      for (const group of chunks(drafts)) {
        const saved = await tx
          .insert(creatorVideoPlacements)
          .values(
            group.map(draft => ({
              creatorProfileId: input.creatorProfileId,
              recordingId: draft.recordingId,
              platform: draft.row.platform,
              platformVideoId: draft.row.videoId,
              videoUrl: draft.row.videoUrl,
              videoTitle: draft.row.videoTitle,
              channelId: draft.row.channelId,
              channelName: draft.row.channelName,
              publishedAt: draft.row.publishedAt
                ? new Date(draft.row.publishedAt)
                : null,
              source: THEMATIC_SOURCE,
              sourceSongTitle: draft.row.songTitle,
              availability: draft.row.availability,
              firstObservedAt: draft.firstObservedAt,
              lastObservedAt: draft.lastObservedAt,
            }))
          )
          .onConflictDoUpdate({
            target: [
              creatorVideoPlacements.creatorProfileId,
              creatorVideoPlacements.recordingId,
              creatorVideoPlacements.platform,
              creatorVideoPlacements.platformVideoId,
            ],
            set: {
              videoTitle: drizzleSql`coalesce(excluded.video_title, ${creatorVideoPlacements.videoTitle})`,
              channelId: drizzleSql`coalesce(excluded.channel_id, ${creatorVideoPlacements.channelId})`,
              channelName: drizzleSql`coalesce(excluded.channel_name, ${creatorVideoPlacements.channelName})`,
              publishedAt: drizzleSql`coalesce(excluded.published_at, ${creatorVideoPlacements.publishedAt})`,
              availability: drizzleSql`case when excluded.last_observed_at >= ${creatorVideoPlacements.lastObservedAt} then excluded.availability else ${creatorVideoPlacements.availability} end`,
              firstObservedAt: drizzleSql`least(excluded.first_observed_at, ${creatorVideoPlacements.firstObservedAt})`,
              lastObservedAt: drizzleSql`greatest(excluded.last_observed_at, ${creatorVideoPlacements.lastObservedAt})`,
              updatedAt: drizzleSql`now()`,
            },
          })
          .returning({
            id: creatorVideoPlacements.id,
            recordingId: creatorVideoPlacements.recordingId,
            platformVideoId: creatorVideoPlacements.platformVideoId,
          });
        for (const row of saved) {
          placementIds.set(
            `${row.recordingId}\u0000${row.platformVideoId}`,
            row.id
          );
        }
      }

      const snapshots = drafts.flatMap(draft => {
        const placementId = placementIds.get(
          `${draft.recordingId}\u0000${draft.row.videoId}`
        );
        if (!placementId) throw new Error('Placement upsert lost a row');
        return [...draft.observations.entries()].map(
          ([observedAt, viewCount]) => ({
            creatorProfileId: input.creatorProfileId,
            placementId,
            importId: batch.id,
            source: THEMATIC_SOURCE,
            observedAt: new Date(observedAt),
            viewCount,
          })
        );
      });
      let newSnapshotCount = 0;
      for (const group of chunks(snapshots)) {
        const inserted = await tx
          .insert(creatorVideoPlacementSnapshots)
          .values(group)
          .onConflictDoNothing({
            target: [
              creatorVideoPlacementSnapshots.placementId,
              creatorVideoPlacementSnapshots.source,
              creatorVideoPlacementSnapshots.observedAt,
            ],
          })
          .returning({ id: creatorVideoPlacementSnapshots.id });
        newSnapshotCount += inserted.length;
      }

      return {
        importId: batch.id,
        placementCount: drafts.length,
        newSnapshotCount,
        uniqueVideoCount: new Set(drafts.map(draft => draft.row.videoId)).size,
        unmatchedRowCount,
        rejectedRowCount: parsed.rejected.length,
      };
    },
    { actorId: input.actorUserId, retry: 'serialization' }
  );
}

export async function loadReleaseVideoPlacements(input: {
  readonly creatorProfileId: string;
  readonly releaseId: string;
}): Promise<ReleaseVideoPlacementsView | null> {
  const tracks = await db
    .select({
      recordingId: discogReleaseTracks.recordingId,
      title: discogReleaseTracks.title,
    })
    .from(discogReleaseTracks)
    .innerJoin(
      discogReleases,
      eq(discogReleases.id, discogReleaseTracks.releaseId)
    )
    .where(
      and(
        eq(discogReleases.id, input.releaseId),
        eq(discogReleases.creatorProfileId, input.creatorProfileId),
        isNull(discogReleases.deletedAt)
      )
    )
    .orderBy(
      asc(discogReleaseTracks.discNumber),
      asc(discogReleaseTracks.trackNumber)
    );
  if (tracks.length === 0) return null;
  const recordingIds = [...new Set(tracks.map(track => track.recordingId))];
  const placements = await db
    .select()
    .from(creatorVideoPlacements)
    .where(
      and(
        eq(creatorVideoPlacements.creatorProfileId, input.creatorProfileId),
        inArray(creatorVideoPlacements.recordingId, recordingIds)
      )
    )
    .orderBy(desc(creatorVideoPlacements.lastObservedAt))
    .limit(MAX_LISTED_PLACEMENTS);
  const latest = new Map<string, { viewCount: number | null; at: Date }>();
  for (const group of chunks(placements.map(placement => placement.id))) {
    const rows = await db
      .selectDistinctOn([creatorVideoPlacementSnapshots.placementId], {
        placementId: creatorVideoPlacementSnapshots.placementId,
        viewCount: creatorVideoPlacementSnapshots.viewCount,
        observedAt: creatorVideoPlacementSnapshots.observedAt,
      })
      .from(creatorVideoPlacementSnapshots)
      .where(
        and(
          eq(
            creatorVideoPlacementSnapshots.creatorProfileId,
            input.creatorProfileId
          ),
          inArray(creatorVideoPlacementSnapshots.placementId, group)
        )
      )
      .orderBy(
        creatorVideoPlacementSnapshots.placementId,
        desc(creatorVideoPlacementSnapshots.observedAt)
      );
    for (const row of rows) {
      latest.set(row.placementId, {
        viewCount: row.viewCount,
        at: row.observedAt,
      });
    }
  }
  return summarizeReleasePlacements(
    tracks,
    placements.map(placement => {
      const snapshot = latest.get(placement.id);
      return {
        recordingId: placement.recordingId,
        view: {
          id: placement.id,
          platformVideoId: placement.platformVideoId,
          videoUrl: placement.videoUrl,
          videoTitle: placement.videoTitle,
          channelId: placement.channelId,
          channelName: placement.channelName,
          publishedAt: placement.publishedAt?.toISOString() ?? null,
          availability:
            placement.availability === 'unavailable'
              ? 'unavailable'
              : 'available',
          source: placement.source,
          lastObservedAt: placement.lastObservedAt.toISOString(),
          viewCount: snapshot?.viewCount ?? null,
          viewCountObservedAt: snapshot?.at.toISOString() ?? null,
        },
      };
    })
  );
}

/**
 * Unique videos and channels count once even when a video uses two tracks; a
 * repeat channel is one with more than one recording-video placement.
 */
export function summarizeReleasePlacements(
  tracks: readonly { readonly recordingId: string; readonly title: string }[],
  placements: readonly {
    readonly recordingId: string;
    readonly view: RecordingVideoPlacements['placements'][number];
  }[]
): ReleaseVideoPlacementsView {
  const seen = new Set<string>();
  const recordings: RecordingVideoPlacements[] = [];
  for (const track of tracks) {
    if (seen.has(track.recordingId)) continue;
    seen.add(track.recordingId);
    recordings.push({
      recordingId: track.recordingId,
      title: track.title,
      placements: placements
        .filter(placement => placement.recordingId === track.recordingId)
        .map(placement => placement.view),
    });
  }
  const placementsByChannel = new Map<string, number>();
  const videos = new Set<string>();
  let lastObservedAt: string | null = null;
  for (const { view } of placements) {
    videos.add(view.platformVideoId);
    const channel = view.channelId ?? view.channelName?.toLowerCase();
    if (channel) {
      placementsByChannel.set(
        channel,
        (placementsByChannel.get(channel) ?? 0) + 1
      );
    }
    if (!lastObservedAt || view.lastObservedAt > lastObservedAt) {
      lastObservedAt = view.lastObservedAt;
    }
  }
  return {
    recordings,
    placementCount: placements.length,
    uniqueVideoCount: videos.size,
    uniqueChannelCount: placementsByChannel.size,
    repeatChannelCount: [...placementsByChannel.values()].filter(
      count => count > 1
    ).length,
    lastObservedAt,
  };
}

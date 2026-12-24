import { randomUUID } from 'node:crypto';
import { sql as drizzleSql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DbType } from '@/lib/db';
import { setupRoyaltyDatabase } from '../test-utils/db/royalty-database';

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({
  get db() {
    return state.db;
  },
}));
vi.mock('@/lib/db/legacy-transaction', () => ({
  runAtomicDbOperation: (
    fn: (tx: unknown) => Promise<unknown>,
    options: { actorId: string }
  ) =>
    // Production binds the actor identity on the application role; catalog
    // tables enable RLS without policies, so only the placement policies apply.
    (state.db as DbType).transaction(async tx => {
      await tx.execute(
        drizzleSql`SELECT set_config('app.clerk_user_id', ${options.actorId}, true)`
      );
      return fn(tx);
    }),
}));

import {
  importThematicPlacements,
  loadReleaseVideoPlacements,
  previewThematicPlacementImport,
} from '@/lib/library/creator-placements/store.server';

let db: DbType;
let close: () => Promise<void>;
const userA = randomUUID();
const userB = randomUUID();
const profileA = randomUUID();
const profileB = randomUUID();
const releaseA = randomUUID();
const recMay = randomUUID();
const recMayRemix = randomUUID();
const recJune = randomUUID();
const recB = randomUUID();

const HEADER =
  'Song,Artist,ISRC,Video URL,Video Title,Channel Name,Views,Date Observed';
const MARCH = [
  HEADER,
  'May Fit,Synthetic Artist,USS1Z2400001,https://youtu.be/AAAAAAAAAA1,Morning Run,Creator One,"1,000",2024-03-01',
  'June Run,Synthetic Artist,,https://youtu.be/AAAAAAAAAA2,Evening Run,Creator One,500,2024-03-01',
  'June Run,Synthetic Artist,,https://youtu.be/AAAAAAAAAA1,Morning Run,Creator One,1000,2024-03-01',
  'May Fit (Sped Up),Synthetic Artist,,https://youtu.be/AAAAAAAAAA3,Fast,Creator Two,9,2024-03-01',
  'Unknown Song,Synthetic Artist,,https://youtu.be/AAAAAAAAAA4,Other,Creator Three,1,2024-03-01',
  'May Fit,Synthetic Artist,USS1Z2400001,javascript:alert(1),Bad,Creator Four,1,2024-03-01',
].join('\n');
const FEBRUARY = [
  HEADER,
  'May Fit,Synthetic Artist,USS1Z2400001,https://www.youtube.com/watch?v=AAAAAAAAAA1,Morning Run,Creator One,400,2024-02-01',
].join('\n');

async function seed() {
  await db.execute(drizzleSql`
    INSERT INTO users (id, email, user_status) VALUES
      (${userA}, ${`${userA}@example.test`}, 'profile_claimed'),
      (${userB}, ${`${userB}@example.test`}, 'profile_claimed')
  `);
  await db.execute(drizzleSql`
    INSERT INTO creator_profiles (id, user_id, creator_type, username, username_normalized, display_name) VALUES
      (${profileA}, ${userA}, 'artist', 'placements-a', 'placements-a', 'A'),
      (${profileB}, ${userB}, 'artist', 'placements-b', 'placements-b', 'B')
  `);
  await db.execute(drizzleSql`
    INSERT INTO user_profile_claims (user_id, creator_profile_id, role) VALUES
      (${userA}, ${profileA}, 'owner'), (${userB}, ${profileB}, 'owner')
  `);
  await db.execute(drizzleSql`
    INSERT INTO discog_recordings (id, creator_profile_id, title, slug, isrc) VALUES
      (${recMay}, ${profileA}, 'May Fit', 'may-fit', 'USS1Z2400001'),
      (${recMayRemix}, ${profileA}, 'May Fit (Night Remix)', 'may-fit-remix', NULL),
      (${recJune}, ${profileA}, 'June Run', 'june-run', NULL),
      (${recB}, ${profileB}, 'May Fit', 'may-fit', NULL)
  `);
  await db.execute(drizzleSql`
    INSERT INTO discog_releases (id, creator_profile_id, title, slug) VALUES
      (${releaseA}, ${profileA}, 'Seasons', 'seasons')
  `);
  await db.execute(drizzleSql`
    INSERT INTO discog_release_tracks (release_id, recording_id, title, slug, track_number) VALUES
      (${releaseA}, ${recMay}, 'May Fit', 'may-fit', 1),
      (${releaseA}, ${recJune}, 'June Run', 'june-run', 2)
  `);
}

function marchImport(observedAt = '2024-03-02T00:00:00Z') {
  return importThematicPlacements({
    creatorProfileId: profileA,
    actorUserId: userA,
    csvText: MARCH,
    observedAt: new Date(observedAt),
    mappings: {
      'isrc:USS1Z2400001': recMay,
      'title:june run|synthetic artist': recJune,
    },
  });
}

function rowsOf<T>(result: unknown): T[] {
  return (
    Array.isArray(result) ? result : (result as { rows: T[] }).rows
  ) as T[];
}

async function counts() {
  const [row] = rowsOf<{
    placements: number;
    videos: number;
    snapshots: number;
  }>(
    await db.execute(drizzleSql`
      SELECT
        (SELECT count(*)::int FROM creator_video_placements) AS placements,
        (SELECT count(DISTINCT platform_video_id)::int FROM creator_video_placements) AS videos,
        (SELECT count(*)::int FROM creator_video_placement_snapshots) AS snapshots
    `)
  );
  return row;
}

describe.skipIf(!process.env.DATABASE_URL)('creator placement import', () => {
  beforeAll(async () => {
    ({ db, close } = await setupRoyaltyDatabase());
    state.db = db;
    await seed();
  }, 120_000);
  afterAll(async () => close?.());

  it('previews suggestions without attaching editions or unknown titles', async () => {
    const preview = await previewThematicPlacementImport({
      creatorProfileId: profileA,
      csvText: MARCH,
    });
    const byTitle = Object.fromEntries(
      preview.songs.map(song => [song.songTitle, song])
    );
    expect(preview).toMatchObject({
      totalRowCount: 6,
      placementRowCount: 5,
      uniqueVideoCount: 4,
      rejected: { unsafe_url: 1 },
    });
    expect(byTitle['May Fit']).toMatchObject({
      match: 'isrc',
      suggestedRecordingId: recMay,
    });
    expect(byTitle['June Run']).toMatchObject({
      match: 'exact_title',
      suggestedRecordingId: recJune,
    });
    expect(byTitle['May Fit (Sped Up)']).toMatchObject({
      match: 'ambiguous',
      suggestedRecordingId: null,
    });
    expect(byTitle['Unknown Song']).toMatchObject({
      match: 'none',
      suggestedRecordingId: null,
    });
    expect(preview.recordings.map(recording => recording.id)).not.toContain(
      recB
    );
  });

  it('imports confirmed songs once, even when the same export is imported twice', async () => {
    const first = await marchImport();
    expect(first).toMatchObject({
      placementCount: 3,
      newSnapshotCount: 3,
      uniqueVideoCount: 2,
      unmatchedRowCount: 2,
      rejectedRowCount: 1,
    });
    const second = await marchImport();
    expect(second).toMatchObject({ placementCount: 3, newSnapshotCount: 0 });
    expect(await counts()).toEqual({ placements: 3, videos: 2, snapshots: 3 });

    const view = await loadReleaseVideoPlacements({
      creatorProfileId: profileA,
      releaseId: releaseA,
    });
    expect(view).toMatchObject({
      placementCount: 3,
      uniqueVideoCount: 2,
      uniqueChannelCount: 1,
      repeatChannelCount: 1,
    });
    expect(
      view?.recordings.map(recording => recording.placements.length)
    ).toEqual([1, 2]);
  });

  it('keeps an earlier overlapping snapshot distinct without summing views', async () => {
    await importThematicPlacements({
      creatorProfileId: profileA,
      actorUserId: userA,
      csvText: FEBRUARY,
      observedAt: new Date('2024-02-02T00:00:00Z'),
      mappings: { 'isrc:USS1Z2400001': recMay },
    });
    expect(await counts()).toEqual({ placements: 3, videos: 2, snapshots: 4 });
    const view = await loadReleaseVideoPlacements({
      creatorProfileId: profileA,
      releaseId: releaseA,
    });
    const may = view?.recordings.find(
      recording => recording.recordingId === recMay
    );
    expect(may?.placements[0]).toMatchObject({
      viewCount: 1000,
      viewCountObservedAt: '2024-03-01T00:00:00.000Z',
      lastObservedAt: '2024-03-01T00:00:00.000Z',
    });
  });

  it('isolates workspaces', async () => {
    await expect(
      importThematicPlacements({
        creatorProfileId: profileB,
        actorUserId: userB,
        csvText: FEBRUARY,
        observedAt: new Date('2024-02-02T00:00:00Z'),
        mappings: { 'isrc:USS1Z2400001': recMay },
      })
    ).rejects.toThrow('outside this workspace');
    await expect(
      loadReleaseVideoPlacements({
        creatorProfileId: profileB,
        releaseId: releaseA,
      })
    ).resolves.toBeNull();
    const visibleTo = (userId: string) =>
      db.transaction(async tx => {
        await tx.execute(drizzleSql`SET LOCAL ROLE test_app_user`);
        await tx.execute(
          drizzleSql`SELECT set_config('app.clerk_user_id', ${userId}, true)`
        );
        const [row] = rowsOf<{ n: number }>(
          await tx.execute(
            drizzleSql`SELECT count(*)::int AS n FROM creator_video_placements`
          )
        );
        return row?.n;
      });
    expect(await visibleTo(userA)).toBe(3);
    expect(await visibleTo(userB)).toBe(0);
  });
});

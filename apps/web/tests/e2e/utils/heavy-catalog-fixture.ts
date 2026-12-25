/**
 * Heavy-catalog fixture for the made-up `creator-heavy` persona (JOV-17993).
 *
 * Real accounts look nothing like the tidy six-release baseline: they carry a
 * decade of releases, dozens of open tasks, long titles, missing covers and a
 * wall of links. This seeds exactly that onto the persona's own profile so
 * screen captures show the crowded state. Every value is deterministic; the
 * one upcoming release sits on a fixed date rather than the wall clock.
 */

import { neon } from '@neondatabase/serverless';
import { and, eq, inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/neon-http';
import { DEFAULT_DEV_TEST_AUTH_EMAILS } from '@/lib/auth/dev-test-auth-identity';
import { users } from '@/lib/db/schema/auth';
import { discogReleases, providerLinks } from '@/lib/db/schema/content';
import { socialLinks } from '@/lib/db/schema/links';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { tasks } from '@/lib/db/schema/tasks';
import type {
  TaskAssigneeKind,
  TaskPriority,
  TaskStatus,
} from '@/lib/tasks/types';

export const HEAVY_CATALOG_RELEASE_COUNT = 40;
export const HEAVY_CATALOG_OPEN_TASK_COUNT = 80;
export const HEAVY_CATALOG_LINK_COUNT = 16;
const HEAVY_SLUG_PREFIX = 'heavy-catalog-';
const HEAVY_TASK_MARKER = 'heavy-catalog-fixture';
const COVER_URL = '/android-chrome-512x512.png';

const TITLE_WORDS = [
  'Harbor Lights',
  'Paper Satellites',
  'Static Bloom',
  'Low Tide Choir',
  'Glass Orchard',
  'Northbound Static',
  'Cinder Motel',
  'Velvet Interstate',
  'Quiet Machinery',
  'Lantern Season',
] as const;

const LONG_TITLE_SUFFIXES = [
  '',
  ' (Extended Midnight Version Featuring the Entire String Section)',
  ' - Live From the Old Warehouse on Seventh Street, Remastered',
  '',
  ' (Acoustic)',
] as const;

const RELEASE_TYPES = [
  'single',
  'ep',
  'album',
  'single',
  'compilation',
] as const;

const LINK_PLATFORMS = [
  ['instagram', 'social'],
  ['tiktok', 'social'],
  ['youtube', 'social'],
  ['soundcloud', 'music'],
  ['bandcamp', 'music'],
  ['twitch', 'social'],
  ['linkedin', 'social'],
  ['facebook', 'social'],
  ['twitter', 'social'],
  ['threads', 'social'],
  ['discord', 'social'],
  ['patreon', 'social'],
  ['reddit', 'social'],
  ['pinterest', 'social'],
  ['snapchat', 'social'],
  ['venmo', 'payment'],
] as const satisfies readonly (readonly [string, string])[];

const TASK_VERBS = [
  'Pitch',
  'Clear samples for',
  'Book press for',
  'Refresh the cover of',
  'Write liner notes for',
  'Send stems for',
  'Schedule a teaser for',
  'Fix metadata on',
] as const;

const TASK_STATUSES: readonly TaskStatus[] = ['backlog', 'todo', 'in_progress'];
const TASK_PRIORITIES: readonly TaskPriority[] = [
  'urgent',
  'high',
  'medium',
  'low',
  'none',
];

export interface HeavyCatalogRelease {
  readonly slug: string;
  readonly title: string;
  readonly releaseType: (typeof RELEASE_TYPES)[number];
  readonly releaseDate: Date;
  readonly status: 'released' | 'scheduled';
  readonly artworkUrl: string | null;
  readonly totalTracks: number;
  readonly hasSpotifyLink: boolean;
}

/** 40 releases: one or more per year from 2010, plus one next month. */
export function buildHeavyCatalogReleases(): readonly HeavyCatalogRelease[] {
  const releases: HeavyCatalogRelease[] = [];
  for (let index = 0; index < HEAVY_CATALOG_RELEASE_COUNT - 1; index += 1) {
    const year = 2010 + Math.floor((index * 17) / 39);
    const month = (index * 5) % 12;
    const releaseType = RELEASE_TYPES[index % RELEASE_TYPES.length];
    releases.push({
      slug: `${HEAVY_SLUG_PREFIX}${String(index + 1).padStart(2, '0')}`,
      title: `${TITLE_WORDS[index % TITLE_WORDS.length]}${
        LONG_TITLE_SUFFIXES[index % LONG_TITLE_SUFFIXES.length]
      }${index >= TITLE_WORDS.length ? ` ${Math.floor(index / TITLE_WORDS.length) + 1}` : ''}`,
      releaseType,
      releaseDate: new Date(Date.UTC(year, month, 1 + (index % 27))),
      status: 'released',
      artworkUrl: index % 4 === 3 ? null : COVER_URL,
      totalTracks: releaseType === 'album' ? 12 : releaseType === 'ep' ? 5 : 1,
      hasSpotifyLink: index % 6 !== 5,
    });
  }
  releases.push({
    slug: `${HEAVY_SLUG_PREFIX}40`,
    title: 'Next Month Single That Has Not Come Out Yet',
    releaseType: 'single',
    releaseDate: new Date(Date.UTC(2027, 0, 22)),
    status: 'scheduled',
    artworkUrl: null,
    totalTracks: 1,
    hasSpotifyLink: false,
  });
  return releases;
}

export interface HeavyCatalogTask {
  readonly taskNumber: number;
  readonly title: string;
  readonly status: TaskStatus;
  readonly priority: TaskPriority;
  readonly assigneeKind: TaskAssigneeKind;
  readonly releaseIndex: number | null;
}

/** 80 open tasks, long titles mixed in, about half tied to a release. */
export function buildHeavyCatalogTasks(): readonly HeavyCatalogTask[] {
  return Array.from({ length: HEAVY_CATALOG_OPEN_TASK_COUNT }, (_, index) => {
    const releaseIndex = index % 2 === 0 ? (index * 7) % 39 : null;
    const subject =
      releaseIndex === null
        ? 'the spring tour run'
        : TITLE_WORDS[releaseIndex % TITLE_WORDS.length];
    const longTail =
      index % 5 === 0
        ? ' and confirm every territory, every distributor and every playlist curator replied before Friday'
        : '';
    return {
      taskNumber: index + 1,
      title: `${TASK_VERBS[index % TASK_VERBS.length]} ${subject}${longTail}`,
      status: TASK_STATUSES[index % TASK_STATUSES.length],
      priority: TASK_PRIORITIES[index % TASK_PRIORITIES.length],
      assigneeKind: index % 3 === 0 ? 'jovie' : 'human',
      releaseIndex,
    };
  });
}

function createFixtureDb() {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required to seed the heavy catalog.');
  }
  return drizzle(neon(databaseUrl));
}

/**
 * Seeds the heavy catalog onto the persona's active profile. Call after the
 * persona has signed in once so its user and profile rows exist. Idempotent.
 */
export async function seedHeavyCatalog(): Promise<{ profileId: string }> {
  const db = createFixtureDb();
  const [profile] = await db
    .select({ id: creatorProfiles.id, username: creatorProfiles.username })
    .from(users)
    .innerJoin(creatorProfiles, eq(creatorProfiles.id, users.activeProfileId))
    .where(eq(users.email, DEFAULT_DEV_TEST_AUTH_EMAILS['creator-heavy']))
    .limit(1);
  if (!profile) {
    throw new Error('Sign in as creator-heavy before seeding its catalog.');
  }

  const releaseIds: string[] = [];
  for (const release of buildHeavyCatalogReleases()) {
    const values = {
      creatorProfileId: profile.id,
      title: release.title,
      slug: release.slug,
      releaseType: release.releaseType,
      releaseDate: release.releaseDate,
      status: release.status,
      artworkUrl: release.artworkUrl,
      totalTracks: release.totalTracks,
      label: 'Made-Up Records',
      sourceType: 'manual' as const,
      deletedAt: null,
    };
    const [row] = await db
      .insert(discogReleases)
      .values(values)
      .onConflictDoUpdate({
        target: [discogReleases.creatorProfileId, discogReleases.slug],
        set: { ...values, updatedAt: new Date() },
      })
      .returning({ id: discogReleases.id });
    releaseIds.push(row.id);
    if (release.hasSpotifyLink) {
      await db
        .insert(providerLinks)
        .values({
          providerId: 'spotify',
          ownerType: 'release',
          releaseId: row.id,
          url: `https://open.spotify.com/album/heavycatalog${release.slug.slice(-2)}`,
          isPrimary: true,
          sourceType: 'manual',
        })
        .onConflictDoNothing();
    }
  }

  const fixtureReleaseRows = await db
    .select({ id: discogReleases.id, slug: discogReleases.slug })
    .from(discogReleases)
    .where(eq(discogReleases.creatorProfileId, profile.id));
  const strayReleaseIds = fixtureReleaseRows
    .filter(row => !row.slug.startsWith(HEAVY_SLUG_PREFIX))
    .map(row => row.id);
  if (strayReleaseIds.length > 0) {
    await db
      .update(discogReleases)
      .set({ deletedAt: new Date() })
      .where(
        and(
          eq(discogReleases.creatorProfileId, profile.id),
          inArray(discogReleases.id, strayReleaseIds)
        )
      );
  }

  for (const [index, [platform, platformType]] of LINK_PLATFORMS.entries()) {
    const values = {
      creatorProfileId: profile.id,
      platform,
      platformType,
      url: `https://${platform}.com/${profile.username}`,
      displayText: `Heavy Catalog Artist on ${platform}`,
      isActive: true,
      sortOrder: index + 1,
      state: 'active' as const,
    };
    const [existing] = await db
      .select({ id: socialLinks.id })
      .from(socialLinks)
      .where(
        and(
          eq(socialLinks.creatorProfileId, profile.id),
          eq(socialLinks.platform, platform)
        )
      )
      .limit(1);
    if (existing) {
      await db
        .update(socialLinks)
        .set({ ...values, updatedAt: new Date() })
        .where(eq(socialLinks.id, existing.id));
    } else {
      await db.insert(socialLinks).values(values);
    }
  }

  await db.delete(tasks).where(eq(tasks.creatorProfileId, profile.id));
  await db.insert(tasks).values(
    buildHeavyCatalogTasks().map((task, index) => ({
      creatorProfileId: profile.id,
      taskNumber: task.taskNumber,
      title: task.title,
      status: task.status,
      priority: task.priority,
      assigneeKind: task.assigneeKind,
      agentStatus: 'approved' as const,
      releaseId:
        task.releaseIndex === null ? null : releaseIds[task.releaseIndex],
      position: index * 1024,
      metadata: { fixture: HEAVY_TASK_MARKER },
    }))
  );

  return { profileId: profile.id };
}

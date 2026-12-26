/**
 * Two invented artists for the signed-in crawl. `heavy` is a working artist
 * with an old, uneven catalog, the case tidy fixtures hide: songs from 2010 to
 * next month, launch tasks left on old songs, long titles, missing covers and
 * quiet numbers. `empty` has finished setup and added nothing.
 */

import { neon } from '@neondatabase/serverless';
import type { Page } from '@playwright/test';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/neon-http';
import { audienceMembers } from '@/lib/db/schema/analytics';
import { users } from '@/lib/db/schema/auth';
import { chatConversations, chatMessages } from '@/lib/db/schema/chat';
import { discogReleases, discogTracks } from '@/lib/db/schema/content';
import { socialLinks } from '@/lib/db/schema/links';
import { creatorContacts, creatorProfiles } from '@/lib/db/schema/profiles';
import { tasks } from '@/lib/db/schema/tasks';
import { DEFAULT_RELEASE_TASK_TEMPLATE } from '@/lib/release-tasks/default-template';
import { ensureDevTestAuthPersona } from '../../helpers/dev-test-auth-personas';

export type CrawlCatalog = 'heavy' | 'empty';

const DAY = 86_400_000;
const COVER = 'https://i.scdn.co/image/crawl-cover-';

const TITLES = [
  'Glass Hours',
  'Second Sunrise',
  'Paper Satellites',
  'North of Nowhere (feat. Ida Marlowe & The Quiet Parade) [Extended Midnight Version]',
  'Slow Cinema',
  'Undertow',
  'Kerosene Summer',
  'Every Room in the House',
  'Lanterns',
  'Low Tide',
  'Half Moon Motel',
  'Static Bloom',
  'Velvet Exit',
  'Holding Pattern',
  'Good Weather',
  'Lucky Number',
  'Blue Hour',
  'Parallel',
  'The Long Way Down to the Harbour Before the Lights Come On',
  'Tremor',
];
const PEOPLE = [
  ['Priya Raman', 'Los Angeles', 'US'],
  ['Mateo Cruz', 'Mexico City', 'MX'],
  ['Hanna Lindqvist', 'Stockholm', 'SE'],
  ['Theo Okafor', 'London', 'GB'],
  ['June Park', 'Seoul', 'KR'],
  ['Alexandria Montgomery-Fitzwilliam', 'San Francisco', 'US'],
];

const pick = <T>(list: readonly T[], index: number): T =>
  list[index % list.length] as T;

export async function seedCrawlCatalog(catalog: CrawlCatalog): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('The crawl needs the seeded CI DATABASE_URL.');
  const db = drizzle(neon(url));
  const actor = await ensureDevTestAuthPersona(
    catalog === 'heavy' ? 'creator-ready' : 'creator'
  );
  const [profile] = await db
    .select({ id: creatorProfiles.id, userId: creatorProfiles.userId })
    .from(creatorProfiles)
    .innerJoin(users, eq(users.activeProfileId, creatorProfiles.id))
    .where(eq(users.email, actor.email))
    .limit(1);
  if (!profile?.userId) throw new Error('The crawl artist was not created.');
  const id = profile.id;

  await db
    .update(creatorProfiles)
    .set({
      displayName: catalog === 'heavy' ? 'Mara Vale' : 'Nico Reyes',
      onboardingCompletedAt: new Date(),
      isPublic: true,
      bio:
        catalog === 'heavy'
          ? 'Producer and singer. Songs for late drives and early mornings.'
          : null,
    })
    .where(eq(creatorProfiles.id, id));
  await db
    .update(users)
    .set({ name: catalog === 'heavy' ? 'Mara Vale' : 'Nico Reyes' })
    .where(eq(users.id, profile.userId));
  if (catalog === 'empty') return;

  const now = Date.now();
  const releases = await db
    .insert(discogReleases)
    .values(
      Array.from({ length: 40 }, (_, index) => {
        // Next month, last week, then back to 2010.
        const daysAgo =
          index === 0 ? -30 : index === 1 ? 6 : Math.round(index * 146);
        const title =
          pick(TITLES, index) + (index >= TITLES.length ? ' (Remix)' : '');
        const releaseType =
          index % 9 === 4 ? 'album' : index % 7 === 3 ? 'ep' : 'single';
        return {
          creatorProfileId: id,
          title,
          slug: `crawl-${index}`,
          releaseType: releaseType as 'album' | 'ep' | 'single',
          releaseDate: index === 17 ? null : new Date(now - daysAgo * DAY),
          status: index === 0 ? 'scheduled' : 'released',
          artworkUrl: index % 11 === 6 ? null : `${COVER}${index}`,
          totalTracks:
            releaseType === 'album' ? 12 : releaseType === 'ep' ? 5 : 1,
          label: index % 3 ? 'Vale Recordings' : null,
        };
      })
    )
    .onConflictDoNothing()
    .returning({ id: discogReleases.id, slug: discogReleases.slug });
  // A retried test finds its own rows and seeds nothing twice.
  if (releases.length === 0) return;

  await db.insert(discogTracks).values(
    releases.map((release, index) => ({
      releaseId: release.id,
      creatorProfileId: id,
      title: pick(TITLES, index),
      slug: `crawl-track-${index}`,
      trackNumber: 1,
      discNumber: 1,
      durationMs: 150_000 + index * 3_700,
      sourceType: 'manual' as const,
    }))
  );

  // The upcoming song and three old ones each carry the whole launch list.
  const withTasks = [0, 9, 22, 31];
  let taskNumber = 5_000;
  await db.insert(tasks).values(
    withTasks.flatMap(slot =>
      DEFAULT_RELEASE_TASK_TEMPLATE.map((item, index) => {
        const release = releases[slot];
        const out = slot === 0 ? now + 30 * DAY : now - slot * 146 * DAY;
        taskNumber += 1;
        return {
          creatorProfileId: id,
          taskNumber,
          title: item.title,
          description: item.explainerText ?? null,
          category: item.category,
          priority: item.priority,
          assigneeKind:
            item.assigneeType === 'human'
              ? ('human' as const)
              : ('jovie' as const),
          status: index % 8 === 7 ? ('done' as const) : ('todo' as const),
          releaseId: release?.id ?? null,
          dueAt: new Date(out + item.dueDaysOffset * DAY),
          position: taskNumber,
        };
      })
    )
  );

  await db.insert(audienceMembers).values(
    Array.from({ length: 64 }, (_, index) => {
      const [name, city, country] = pick(PEOPLE, index);
      const known = index % 5 === 0;
      return {
        creatorProfileId: id,
        type: known ? ('email' as const) : ('anonymous' as const),
        displayName: known ? name : null,
        email: known ? `fan${index}@example.com` : null,
        visits: 1 + (index % 9),
        engagementScore: (index * 7) % 60,
        intentLevel: pick(['low', 'low', 'medium', 'high'] as const, index),
        geoCity: city,
        geoCountry: country,
        deviceType: pick(['mobile', 'mobile', 'desktop'] as const, index),
        latestActionLabel: pick(['Opened profile', 'Listened', null], index),
        fingerprint: `crawl-${index}`,
        firstSeenAt: new Date(now - (index + 3) * DAY),
        lastSeenAt: new Date(now - index * 0.6 * DAY),
      };
    })
  );

  await db.insert(creatorContacts).values([
    {
      creatorProfileId: id,
      role: 'management' as const,
      personName: 'Dana Whitlock',
      companyName: 'Northbound Management',
      territories: ['Worldwide'],
      email: 'dana@example.com',
      preferredChannel: 'email' as const,
    },
    {
      creatorProfileId: id,
      role: 'bookings' as const,
      personName: 'Sam Osei',
      companyName: 'Harbour Agency',
      territories: ['US', 'CA', 'GB', 'DE', 'FR', 'SE'],
      email: 'sam@example.com',
      preferredChannel: 'email' as const,
      sortOrder: 1,
    },
  ]);

  await db.insert(socialLinks).values(
    [
      'spotify',
      'apple_music',
      'youtube',
      'soundcloud',
      'instagram',
      'tiktok',
      'twitter',
      'facebook',
      'bandcamp',
      'tidal',
      'deezer',
      'twitch',
    ].map((platform, index) => ({
      creatorProfileId: id,
      platform,
      platformType: index < 4 ? 'dsp' : 'social',
      url: `https://${platform.replace('_', '')}.com/maravale`,
      displayText: null,
      isActive: true,
      sortOrder: index + 2,
      state: 'active' as const,
    }))
  );

  const chats = await db
    .insert(chatConversations)
    .values(
      [
        'Plan the Glass Hours launch',
        'Pitch note for editors',
        'Which song should lead the summer playlist, and what should I post the week before it comes out?',
        'Cover ideas',
        'Fans in Stockholm',
        null,
      ].map((title, index) => ({
        userId: profile.userId,
        creatorProfileId: id,
        title,
        updatedAt: new Date(now - index * 2 * DAY),
      }))
    )
    .returning({ id: chatConversations.id });
  await db.insert(chatMessages).values(
    chats.flatMap(chat => [
      {
        conversationId: chat.id,
        role: 'user' as const,
        content: 'What should I do this week for Glass Hours?',
      },
      {
        conversationId: chat.id,
        role: 'assistant' as const,
        content:
          'Three things matter this week.\n\n1. **Send the pitch.** Editors need it four weeks ahead.\n2. **Pick the cover.** Two options are ready.\n3. **Tell your list.** 13 people asked for updates.\n\nI can write the pitch now if you like.',
      },
    ])
  );
}

/** Covers drawn on the fly, so no picture files or real artwork are needed. */
export async function serveCrawlCovers(page: Page): Promise<void> {
  await page.context().route(/crawl-cover-/, route => {
    const seed = Number(/crawl-cover-(\d+)/.exec(route.request().url())?.[1]);
    const hue = [218, 262, 322, 205, 285][seed % 5] ?? 218;
    const x = 20 + ((seed * 37) % 60);
    const y = 20 + ((seed * 53) % 60);
    return route.fulfill({
      contentType: 'image/svg+xml',
      body: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="640" height="640"><defs><radialGradient id="g" cx="${x}%" cy="${y}%" r="75%"><stop offset="0" stop-color="hsl(${hue} 70% ${46 + (seed % 4) * 7}%)"/><stop offset=".6" stop-color="hsl(${hue} 45% 14%)"/><stop offset="1" stop-color="#07080a"/></radialGradient></defs><rect width="100" height="100" fill="url(#g)"/><circle cx="${100 - x}" cy="${y}" r="${8 + (seed % 6) * 3}" fill="#f4f4f6" opacity=".82"/></svg>`,
    });
  });
}

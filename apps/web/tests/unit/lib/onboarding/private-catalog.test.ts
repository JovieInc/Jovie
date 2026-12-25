import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import type { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { buildLibraryReleaseAssets } from '@/app/app/(shell)/library/library-data';
import { decideClaimVerification } from '@/lib/claim/claim-verification-review.server';
import type { DbOrTransaction } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { chatConversations, chatMessages } from '@/lib/db/schema/chat';
import { discogReleases, discogReleaseTracks } from '@/lib/db/schema/content';
import { socialLinks } from '@/lib/db/schema/links';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import { getReleasesForProfile } from '@/lib/discography/queries';
import { processSpotifyImportRetryJob } from '@/lib/ingestion/jobs/spotify-import-retry';
import { resumePrivateCatalog } from '@/lib/onboarding/catalog-import.server';
import { materializeClaimedOnboardingProfile } from '@/lib/onboarding/claim-profile';
import { calculateRequiredProfileCompletion } from '@/lib/profile/completion';
import { mapReleaseToViewModel } from '@/lib/releases/release-view-models';

vi.mock('next/navigation', async actual =>
  actual<typeof import('next/navigation')>()
);
const h = vi.hoisted(() => ({
  client: null as unknown as PGlite,
  db: null as unknown as ReturnType<typeof drizzle>,
  after: [] as (() => Promise<void>)[],
  catalog: vi.fn(),
  viewer: null as string | null,
  retry: vi.fn(async (_payload: unknown) => null),
  sync: vi.fn(),
}));
vi.mock('@/lib/env-server', async original => {
  const mod = await original<typeof import('@/lib/env-server')>();
  return {
    ...mod,
    env: { ...mod.env, DATABASE_URL: 'postgresql://localhost/in_memory' },
  };
});
vi.mock('@/lib/db', async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { drizzle } = await import('drizzle-orm/pglite');
  h.client = new PGlite();
  h.db = drizzle(h.client);
  return { db: h.db };
});
vi.mock('@/lib/auth/session', () => ({
  withDbSessionTx: (fn: (tx: unknown) => Promise<unknown>) =>
    h.db.transaction(tx => fn(tx)),
}));
vi.mock('@/lib/ingestion/session', () => ({
  withSystemIngestionSession: (fn: (tx: unknown) => Promise<unknown>) =>
    h.db.transaction(tx => fn(tx)),
}));
vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: async () => ({ userId: h.viewer }),
}));
vi.mock('@/lib/next/schedule-after', () => ({
  scheduleAfter: (fn: () => Promise<void>) => h.after.push(fn),
}));
vi.mock('@/lib/claim/claim-verification.server', () => ({
  requestClaimVerification: vi.fn(),
}));
vi.mock('@/lib/onboarding/claim-side-effects', () => ({
  recordClaimedStage: vi.fn(),
}));
vi.mock('@/lib/tasks/chat-work-record', () => ({
  ensureChatWorkRecord: vi.fn(),
}));
vi.mock('@/lib/acquisition/artist-offer-funnel.server', () => ({
  recordArtistOfferStage: vi.fn(),
}));
vi.mock('@/lib/analytics/signup-funnel.server', () => ({
  recordFunnelStep: vi.fn(),
}));
vi.mock('@/lib/onboarding/spotify-import-retry', async actual => ({
  ...(await actual<typeof import('@/lib/onboarding/spotify-import-retry')>()),
  enqueueSpotifyImportRetry: h.retry,
}));
vi.mock('@/lib/cache/releases', () => ({ invalidateReleaseCaches: vi.fn() }));
vi.mock('@/lib/cache/profile', () => ({ invalidateProfileCache: vi.fn() }));
vi.mock('@/lib/discography/spotify-import', async actual => ({
  ...(await actual<typeof import('@/lib/discography/spotify-import')>()),
  syncReleasesFromSpotify: h.sync,
}));
vi.mock('@/lib/spotify', async actual => ({
  ...(await actual<typeof import('@/lib/spotify')>()),
  getSpotifyArtistAlbums: h.catalog,
  getSpotifyAlbums: async () => [album],
  getSpotifyTracks: async () => [],
}));
vi.mock('@/lib/error-tracking', () => ({
  captureError: vi.fn(),
  captureWarning: vi.fn(),
}));

const artist = {
  id: 'FictionalSun0000000001',
  name: 'Fictional Sun',
  url: 'https://open.spotify.com/artist/FictionalSun0000000001',
  imageUrl: 'https://i.scdn.co/image/fictionalsun',
  genres: ['ambient'],
  followers: 600,
};
const song = {
  id: 'TestMoon00000000000001',
  title: 'Invented Moon',
  releaseType: 'single',
  releaseDate: '2025-01-02',
  artworkUrl: 'https://i.scdn.co/image/inventedmoon',
  spotifyUrl: 'https://open.spotify.com/album/TestMoon00000000000001',
};
const album = {
  id: song.id,
  name: song.title,
  release_date: song.releaseDate,
  release_date_precision: 'day',
  total_tracks: 1,
  album_type: 'single',
  external_urls: { spotify: song.spotifyUrl },
  artists: [artist],
  images: [{ url: song.artworkUrl }],
  tracks: {
    items: [
      {
        id: 'TestTrack0000000000001',
        name: song.title,
        disc_number: 1,
        track_number: 1,
        explicit: false,
        duration_ms: 120000,
        artists: [artist],
      },
    ],
  },
};
beforeAll(async () => {
  const dir = path.join(process.cwd(), 'drizzle', 'migrations');
  const journal = JSON.parse(
    readFileSync(path.join(dir, 'meta', '_journal.json'), 'utf8')
  );
  for (const { tag } of journal.entries)
    await h.client.exec(
      readFileSync(path.join(dir, tag + '.sql'), 'utf8').replaceAll(
        '--> statement-breakpoint',
        ''
      )
    );
  h.catalog.mockResolvedValue({ albums: [album], total: 1, complete: true });
}, 180000);
afterAll(async () => {
  vi.unstubAllEnvs();
  await h.client.close();
});
beforeEach(async () => {
  h.after.length = 0;
  await h.client.exec(
    'TRUNCATE chat_messages,chat_conversations,creator_profiles,users CASCADE'
  );
});

async function claim(handle: string, followers: number) {
  const [user] = await h.db
    .insert(users)
    .values({
      email: handle + '@example.test',
      userStatus: 'waitlist_approved',
    })
    .returning();
  const userId = user.id;
  const [conversation] = await h.db
    .insert(chatConversations)
    .values({ userId, sessionId: handle })
    .returning();
  const conversationId = conversation.id;
  const events = [
    {
      toolName: 'confirmSpotifyArtist',
      output: {
        action: 'spotify_artist_confirmed',
        artist: { ...artist, followers },
        spotifyArtistId: artist.id,
        catalog: { total: 1, releases: [song] },
      },
    },
    { toolName: 'checkHandle', output: { action: 'handle_confirmed', handle } },
  ];
  await h.db.insert(chatMessages).values({
    conversationId,
    role: 'assistant',
    content: 'Done',
    toolCalls: events.map(e => ({
      ...e,
      toolCallId: e.toolName,
      schemaVersion: 2,
      state: 'succeeded',
      uiHint: 'artifact',
    })),
  });
  const { profileId } = await materializeClaimedOnboardingProfile({
    userId,
    conversationId,
    ipAddress: null,
    userAgent: null,
  });
  if (!profileId) throw new Error('Missing test profile');
  const [profile] = await h.db
    .select()
    .from(creatorProfiles)
    .where(eq(creatorProfiles.id, profileId));
  return { userId, profileId, profile };
}

it('opens two private accounts from one lookup before the network finishes, then accepts only a proven owner', async () => {
  const first = await claim('firstsun', artist.followers);
  const second = await claim('secondsun', 90000);
  for (const { profile, profileId } of [first, second]) {
    expect(profile).toMatchObject({
      spotifyId: null,
      isPublic: false,
      displayName: artist.name,
      avatarUrl: artist.imageUrl,
      spotifyUrl: artist.url,
    });

    expect(
      calculateRequiredProfileCompletion({
        ...profile,
        handle: profile.username,
        hasMusicLinks: Boolean(profile.spotifyUrl),
      }).isComplete
    ).toBe(true);

    const releases = await getReleasesForProfile(profileId);
    const work = buildLibraryReleaseAssets(
      releases.map(r =>
        mapReleaseToViewModel(
          r,
          {} as Parameters<typeof mapReleaseToViewModel>[1],
          profileId,
          profile.username
        )
      )
    );
    expect(work).toMatchObject([
      {
        title: song.title,
        artworkUrl: song.artworkUrl,
        providers: [{ url: song.spotifyUrl }],
      },
    ]);
    expect(
      await h.db
        .select()
        .from(socialLinks)
        .where(eq(socialLinks.creatorProfileId, profileId))
    ).toMatchObject([{ url: artist.url }]);
  }
  expect(h.catalog).not.toHaveBeenCalled();
  expect(h.after).toHaveLength(2);
  await h.after.shift()?.();
  expect(h.retry).not.toHaveBeenCalled();
  expect(await h.db.select().from(discogReleaseTracks)).toHaveLength(1);
  expect((await getReleasesForProfile(first.profileId))[0].totalTracks).toBe(1);
  await h.db.insert(discogReleases).values({
    creatorProfileId: first.profileId,
    title: 'My own song',
    slug: 'own',
  });
  await h.db
    .update(creatorProfiles)
    .set({ displayName: 'My name' })
    .where(eq(creatorProfiles.id, first.profileId));
  const decide = (profileId: string, decision: 'reject' | 'approve') =>
    decideClaimVerification({
      profileId,
      decision,
      fromCard: true,
      decidedBy: null,
    });
  expect(await decide(first.profileId, 'reject')).toMatchObject({
    outcome: 'decided',
  });
  expect(
    await h.db
      .select()
      .from(discogReleases)
      .where(eq(discogReleases.creatorProfileId, first.profileId))
  ).toMatchObject([{ title: 'My own song' }]);
  expect(
    await h.db
      .select()
      .from(creatorProfiles)
      .where(eq(creatorProfiles.id, first.profileId))
  ).toMatchObject([
    {
      userId: first.userId,
      displayName: 'My name',
      avatarUrl: null,
      spotifyUrl: null,
    },
  ]);
  expect(await decide(second.profileId, 'approve')).toMatchObject({
    outcome: 'decided',
  });
  expect(
    await h.db
      .select()
      .from(creatorProfiles)
      .where(eq(creatorProfiles.spotifyId, artist.id))
  ).toMatchObject([{ id: second.profileId }]);
  await h.after.shift()?.();
  expect(h.catalog).toHaveBeenCalledTimes(1);
});

it('rehydrates a legacy owner once, even from two stale reads, and retries a failed import', async () => {
  const { profile, userId, profileId } = await claim('legacysun', 30);
  h.after.length = 0;
  const settings = { ...profile.settings };
  delete settings.privateCatalog;
  await h.db
    .delete(discogReleases)
    .where(eq(discogReleases.creatorProfileId, profileId));
  await h.db
    .delete(socialLinks)
    .where(eq(socialLinks.creatorProfileId, profileId));
  const [legacy] = await h.db
    .update(creatorProfiles)
    .set({ settings, avatarUrl: null, spotifyUrl: null })
    .where(eq(creatorProfiles.id, profileId))
    .returning();
  const open = () =>
    h.db.transaction(tx =>
      resumePrivateCatalog(tx as unknown as DbOrTransaction, legacy, userId)
    );
  expect(await open()).toMatchObject({
    avatarUrl: artist.imageUrl,
    spotifyUrl: artist.url,
  });
  await open();
  expect(h.after).toHaveLength(1);
  h.catalog.mockRejectedValueOnce(new Error('Spotify offline'));
  await h.after.shift()?.();
  expect(h.retry).toHaveBeenCalledWith({
    creatorProfileId: profileId,
    privateUserId: userId,
    spotifyArtistId: artist.id,
  });
  expect(
    await h.db
      .select()
      .from(discogReleases)
      .where(eq(discogReleases.creatorProfileId, profileId))
  ).toMatchObject([{ title: song.title }]);
  const payload = h.retry.mock.calls[0][0];
  expect(await processSpotifyImportRetryJob(payload)).toMatchObject({
    outcome: 'imported',
  });
  expect(await processSpotifyImportRetryJob(payload)).toMatchObject({
    outcome: 'skipped',
  });
  expect(h.catalog).toHaveBeenCalledTimes(2);
});

vi.mock('@sentry/nextjs', () => ({
  logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() },
  startSpan: (_: unknown, run: (span: unknown) => unknown) =>
    run({ setAttribute: vi.fn() }),
  addBreadcrumb: vi.fn(),
  captureMessage: vi.fn(),
  captureException: vi.fn(),
}));
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidateTag: vi.fn(),
}));
vi.mock('@/lib/rate-limit', () => ({
  publicArtistApiLimiter: { limit: async () => ({ success: true }) },
  createRateLimitHeaders: () => ({}),
  getClientIP: () => '127.0.0.1',
}));
vi.mock('@/lib/share/image-utils', () => ({
  loadSatoshiFont: async () => new ArrayBuffer(1),
}));
vi.mock('next/og', () => ({
  ImageResponse: class extends Response {
    constructor(_: unknown, options: ResponseInit) {
      super(null, options);
    }
  },
}));
vi.mock('@neondatabase/serverless', async actual => ({
  ...(await actual<typeof import('@neondatabase/serverless')>()),
  neon: () => ({
    query: async (sql: string, args: unknown[]) =>
      (await h.client.query(sql, args)).rows,
  }),
}));
vi.mock('@/lib/blog/getBlogPosts', () => ({
  getBlogPosts: async () => [],
  isBlogPostIndexable: vi.fn(),
}));
vi.mock('@/lib/changelog-source', () => ({
  getChangelogReleases: async () => [],
}));
vi.mock('@/lib/engineering-publication', () => ({
  getPublishedEngineeringStories: async () => [],
}));

it('keeps profile, release, smart link, previews, search, sitemap and API private for anonymous and unrelated sessions', async () => {
  vi.stubEnv('DATABASE_URL', 'postgresql://localhost/in_memory');
  const username = 'thirdsun';
  const { profileId } = await claim(username, 75000);
  const [release] = await h.db
    .select()
    .from(discogReleases)
    .where(eq(discogReleases.creatorProfileId, profileId));
  const { slug } = release;
  const [stranger] = await h.db
    .insert(users)
    .values({ email: 'observer@example.test', userStatus: 'waitlist_approved' })
    .returning();
  const params = Promise.resolve({ username, slug });
  const { getProfileAndLinks } = await import(
    '@/app/[username]/_lib/public-profile-loader'
  );
  const { getCreatorByUsername } = await import(
    '@/app/[username]/[slug]/_lib/data'
  );
  const { default: smartLink } = await import('@/app/r/[slug]/page');
  const { GET: profilePreview } = await import(
    '@/app/[username]/opengraph-image/route'
  );
  const { GET: songPreview } = await import(
    '@/app/[username]/[slug]/opengraph-image/route'
  );
  const { GET: search } = await import('@/app/api/profile/search/route');
  const { GET: api } = await import('@/app/api/v1/[username]/route');
  const { default: sitemap } = await import('@/app/sitemap');
  for (const viewer of [null, stranger.id]) {
    h.viewer = viewer;
    const request = new Request('http://localhost/' + username + '?q=thirdsun');
    expect(await getProfileAndLinks(username)).toMatchObject({
      status: 'not_found',
      profile: null,
    });
    expect(await getCreatorByUsername(username)).toBeNull();
    await expect(
      smartLink({
        params: Promise.resolve({ slug: slug + '--' + profileId }),
        searchParams: Promise.resolve({}),
      })
    ).rejects.toThrow(/404|NOT_FOUND/);
    expect((await profilePreview(request, { params })).status).toBe(404);
    expect((await songPreview(request, { params })).status).toBe(404);
    expect(await (await search(request)).json()).toMatchObject({
      profiles: [],
    });
    expect((await api(request, { params })).status).toBe(404);
    expect(JSON.stringify(await sitemap())).not.toContain(username);
  }
}, 60000);

import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import type { drizzle } from 'drizzle-orm/pglite';
import { revalidateTag } from 'next/cache';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { getProfileAndLinks } from '@/app/[username]/_lib/public-profile-loader';
import { getCreatorByUsername } from '@/app/[username]/[slug]/_lib/data';
import { GET as songPreview } from '@/app/[username]/[slug]/opengraph-image/route';
import { GET as profilePreview } from '@/app/[username]/opengraph-image/route';
import { GET as search } from '@/app/api/profile/search/route';
import { GET as api } from '@/app/api/v1/[username]/route';
import { buildLibraryReleaseAssets } from '@/app/app/(shell)/library/library-data';
import smartLink from '@/app/r/[slug]/page';
import sitemap from '@/app/sitemap';
import { markClaimVerificationPaid } from '@/lib/claim/claim-payment';
import {
  readClaimVerification,
  withClaimVerification,
} from '@/lib/claim/claim-verification';
import { decideClaimVerification } from '@/lib/claim/claim-verification-review.server';
import { processClaimReachRecheckJob } from '@/lib/claim/reach-recheck.server';
import type { DbOrTransaction } from '@/lib/db';
import { users } from '@/lib/db/schema/auth';
import { chatConversations, chatMessages } from '@/lib/db/schema/chat';
import { discogReleases, discogReleaseTracks } from '@/lib/db/schema/content';
import { ingestionJobs } from '@/lib/db/schema/ingestion';
import { libraryAssetApprovalStatuses } from '@/lib/db/schema/library';
import { socialLinks } from '@/lib/db/schema/links';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import {
  getReleasesForProfile,
  getReleasesForProfileLite,
} from '@/lib/discography/queries';
import { processSpotifyImportRetryJob } from '@/lib/ingestion/jobs/spotify-import-retry';
import { completeMobileProfile } from '@/lib/mobile/complete-profile';
import {
  resumePrivateCatalog,
  selectAccountArtist,
} from '@/lib/onboarding/catalog-import.server';
import { materializeClaimedOnboardingProfile } from '@/lib/onboarding/claim-profile';
import { calculateRequiredProfileCompletion } from '@/lib/profile/completion';
import { profilePublication } from '@/lib/profile/publication';
import { readProfilePublished } from '@/lib/profile/publication-read';
import { mapReleaseToViewModel } from '@/lib/releases/release-view-models';
import { album, artist, song } from './private-catalog.fixture';

vi.unmock('next/navigation');
vi.hoisted(() => {
  vi.stubEnv('DATABASE_URL', 'postgresql://localhost/in_memory');
  vi.stubGlobal(
    'fetch',
    vi.fn().mockRejectedValue(new Error('Offline fixture'))
  );
});
const h = vi.hoisted(() => ({
  client: null as unknown as PGlite,
  db: null as unknown as ReturnType<typeof drizzle>,
  after: [] as (() => Promise<void>)[],
  catalog: vi.fn(),
  reach: vi.fn(),
  review: vi.fn(),
  viewer: null as string | null,
}));
vi.mock('@/lib/db', async () => {
  const { PGlite } = await import('@electric-sql/pglite');
  const { drizzle } = await import('drizzle-orm/pglite');
  h.client = new PGlite();
  h.db = drizzle(h.client);
  const { applyRlsTransactionUser } = await import('@/lib/db/client/session');
  return { db: h.db, applyRlsTransactionUser };
});
vi.mock('@/lib/auth/cached', () => ({
  getCachedAuth: async () => ({ userId: h.viewer }),
}));
vi.mock('@/lib/next/schedule-after', () => ({
  scheduleAfter: (fn: () => Promise<void>) => h.after.push(fn),
}));
vi.mock('@/lib/claim/claim-verification.server', () => ({
  requestClaimVerification: h.review,
  lookupArtistReach: h.reach,
}));
vi.mock('@/lib/spotify', async actual => ({
  ...(await actual<typeof import('@/lib/spotify')>()),
  getSpotifyArtistAlbums: h.catalog,
  getSpotifyAlbums: async () => [album],
  getSpotifyTracks: async () => [],
}));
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
  vi.unstubAllGlobals();
  await h.client.close();
});
beforeEach(async () => {
  h.after.length = 0;
  h.review.mockClear();
  h.viewer = null;
  vi.stubEnv('DATABASE_URL', 'postgresql://localhost/in_memory');
  await h.client.exec(
    'TRUNCATE chat_messages,chat_conversations,creator_profiles,users CASCADE'
  );
});
const retries = () =>
  h.db
    .select()
    .from(ingestionJobs)
    .where(eq(ingestionJobs.jobType, 'spotify_import_retry'));
const releasesOf = (id: string) =>
  h.db
    .select()
    .from(discogReleases)
    .where(eq(discogReleases.creatorProfileId, id));
async function claim(
  handle: string,
  followers: number,
  server: number | null = followers
) {
  h.reach.mockResolvedValue({ followers: server, name: artist.name });
  const [user] = await h.db
    .insert(users)
    .values({
      email: handle + '@fictionalsun.example',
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
  const first = await claim('firstsun', 50000);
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
  expect(h.after).toHaveLength(4);
  await h.after.shift()?.();
  await h.after.shift()?.();
  expect(await retries()).toHaveLength(0);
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
  expect(await releasesOf(first.profileId)).toMatchObject([
    { title: 'My own song' },
  ]);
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
  h.catalog.mockResolvedValueOnce({ albums: [], total: 1, complete: false });
  const paid = markClaimVerificationPaid(
    readClaimVerification(second.profile.settings),
    new Date('2026-12-25T12:00:00Z')
  );
  if (!paid) throw new Error('Payment was not recorded');
  const [held] = await h.db
    .update(creatorProfiles)
    .set({ settings: withClaimVerification(second.profile.settings, paid) })
    .where(eq(creatorProfiles.id, second.profileId))
    .returning();
  expect(held.isPublic).toBe(false);
  expect(await decide(second.profileId, 'approve')).toMatchObject({
    outcome: 'decided',
  });
  expect(
    await h.db
      .select()
      .from(creatorProfiles)
      .where(eq(creatorProfiles.spotifyId, artist.id))
  ).toMatchObject([{ id: second.profileId }]);
  for (const job of h.after) await job();
  expect(h.catalog).toHaveBeenCalledTimes(2);
});
it('rehydrates a legacy owner once, even from two stale reads, and retries a failed import', async () => {
  const { profile, userId, profileId } = await claim('legacysun', 50000);
  h.after.length = 0;
  const settings = { ...profile.settings };
  delete settings.privateCatalog;
  delete settings.signupMatch;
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
  expect(h.after).toHaveLength(2);
  await h.after.shift()?.();
  h.catalog.mockRejectedValueOnce(new Error('Spotify offline'));
  await h.after.shift()?.();
  const [{ payload }] = await retries();
  expect(payload).toMatchObject({
    creatorProfileId: profileId,
    privateUserId: userId,
    spotifyArtistId: artist.id,
  });
  expect(await releasesOf(profileId)).toMatchObject([{ title: song.title }]);
  expect(await processSpotifyImportRetryJob(payload)).toMatchObject({
    outcome: 'imported',
  });
  expect(await processSpotifyImportRetryJob(payload)).toMatchObject({
    outcome: 'skipped',
  });
  expect(h.catalog).toHaveBeenCalledTimes(2);
});
vi.mock('@sentry/nextjs', () => ({
  getClient: vi.fn(),
  logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() },
  startSpan: (_: unknown, run: (span: unknown) => unknown) =>
    run({ setAttribute: vi.fn() }),
  addBreadcrumb: vi.fn(),
  captureMessage: vi.fn(),
  captureException: vi.fn(),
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
it('keeps profile, release, smart link, previews, search, sitemap and API private for anonymous and unrelated sessions', async () => {
  const username = 'thirdsun';
  const { profileId } = await claim(username, 0, 50000);
  expect(await readProfilePublished(username)).toBe(false);
  const [release] = await releasesOf(profileId);
  const { slug } = release;
  // The songs are ready to show, so only the held page keeps them private.
  expect(await getReleasesForProfileLite(profileId)).toHaveLength(1);
  const [stranger] = await h.db
    .insert(users)
    .values({ email: 'observer@example.test', userStatus: 'waitlist_approved' })
    .returning();
  const params = Promise.resolve({ username, slug });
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
it('opens the signed-out page immediately at 49999 despite a forged high count, without a badge, card or identity', async () => {
  expect(await readProfilePublished('openmoon')).toBe(false);
  expect((await getProfileAndLinks('openmoon')).status).toBe('not_found');
  const { profile, profileId, userId } = await claim('openmoon', 90000, 49999);
  expect(profile).toMatchObject({
    isVerified: false,
    isPublic: true,
    spotifyId: null,
    spotifyFollowers: 49999,
  });
  expect(profile.settings).not.toHaveProperty('claimVerification');
  expect(h.review).not.toHaveBeenCalled();
  expect(await readProfilePublished('openmoon')).toBe(true);
  expect(await getProfileAndLinks('openmoon')).toMatchObject({
    status: 'ok',
    profile: { display_name: artist.name },
  });
  // The live page opens with the songs the checkout preview promised, before
  // the background import finishes. A song the artist hides stays hidden.
  const songs = () => getReleasesForProfileLite(profileId);
  expect(await songs()).toMatchObject([{ title: song.title }]);
  await h.db
    .update(libraryAssetApprovalStatuses)
    .set({ profileVisibility: 'hidden' });
  for (const task of h.after) await task();
  expect(await songs()).toEqual([]);
  expect(await getReleasesForProfile(profileId)).toMatchObject([
    { totalTracks: 1 },
  ]);
  const input = { userId, username: 'openmoon', displayName: artist.name };
  await completeMobileProfile(input);
  expect(await readProfilePublished('openmoon')).toBe(true);
  h.reach.mockResolvedValue({ followers: 50000, name: 'Other Moon' });
  await selectAccountArtist(profileId, userId, 'OtherMoon0000000000001');
  expect(await readProfilePublished('openmoon')).toBe(false);
});
it.each([49999, 50000])(
  'holds unknown through owner edits and mobile completion then rechecks at %i',
  async followers => {
    const { profile, profileId, userId } = await claim('quietmoon', 12, null);
    expect(profile.settings).toMatchObject({
      claimVerification: { reachUnknown: true, proofOnly: true },
    });
    expect(
      await profilePublication({ current: profile, ownerRequest: true })
    ).toEqual({ isPublic: false });
    await completeMobileProfile({
      userId,
      username: 'quietmoon',
      displayName: artist.name,
    });
    const read = async () =>
      (
        await h.db
          .select()
          .from(creatorProfiles)
          .where(eq(creatorProfiles.id, profileId))
      )[0];
    expect((await read()).isPublic).toBe(false);
    const bypass = 'UPDATE creator_profiles SET is_public=true WHERE id=$1';
    await h.client.query(bypass, [profileId]);
    expect((await read()).isPublic).toBe(false);
    const job = { creatorProfileId: profileId, spotifyArtistId: artist.id };
    await expect(processClaimReachRecheckJob(job)).rejects.toThrow(
      /still cannot confirm/
    );
    h.reach.mockResolvedValue({ followers, name: artist.name });
    await processClaimReachRecheckJob(job);
    expect(await read()).toMatchObject({
      isPublic: followers < 50000,
      spotifyId: null,
      isVerified: false,
    });
    expect(await processClaimReachRecheckJob(job)).toMatchObject({
      outcome: 'skipped',
    });
  }
);
it('saves the songs and leaves the cache clear to the queued job when a page visit starts the import', async () => {
  const { userId, profileId } = await claim('visitsun', 50000);
  const before = (await retries()).length;
  const clear = vi.mocked(revalidateTag);
  clear.mockReset().mockImplementation(tag => {
    if (tag.startsWith('releases:'))
      throw new Error("revalidateTag can't be called inside a cached function");
  });
  for (const task of h.after.splice(0)) await task();
  expect(await releasesOf(profileId)).toMatchObject([{ title: song.title }]);
  const queued = await retries();
  expect(queued).toHaveLength(before + 1);
  const job = queued.find(
    ({ payload }) => payload.creatorProfileId === profileId
  );
  clear.mockReset();
  expect(await processSpotifyImportRetryJob(job?.payload)).toMatchObject({
    outcome: 'skipped',
  });
  expect(clear).toHaveBeenCalledWith(`releases:${userId}:${profileId}`, 'max');
});

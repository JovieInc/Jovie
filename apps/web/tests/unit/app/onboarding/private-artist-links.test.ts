import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import { and, eq } from 'drizzle-orm';
import type { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { getProfileAndLinks } from '@/app/[username]/_lib/public-profile-loader';
import { decideClaimVerification } from '@/lib/claim/claim-verification-review.server';
import { users } from '@/lib/db/schema/auth';
import { chatConversations, chatMessages } from '@/lib/db/schema/chat';
import { discogReleases } from '@/lib/db/schema/content';
import { ingestionJobs } from '@/lib/db/schema/ingestion';
import { socialLinks } from '@/lib/db/schema/links';
import { creatorProfiles } from '@/lib/db/schema/profiles';
import type { MusicBrainzArtist } from '@/lib/dsp-enrichment/types';
import { IngestionRetryLaterError } from '@/lib/ingestion/jobs/open-retry-job';
import { processJob, SELF_MANAGED_JOB_TYPES } from '@/lib/ingestion/processor';
import { materializeClaimedOnboardingProfile } from '@/lib/onboarding/claim-profile';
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
  reach: vi.fn(),
  byUrl: vi.fn(),
  entry: vi.fn(),
  wikidata: vi.fn(),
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
  getCachedAuth: async () => ({ userId: null }),
}));
vi.mock('@/lib/next/schedule-after', () => ({
  scheduleAfter: (fn: () => Promise<void>) => h.after.push(fn),
}));
vi.mock('@/lib/claim/claim-verification.server', () => ({
  requestClaimVerification: vi.fn(),
  lookupArtistReach: h.reach,
}));
vi.mock('@/lib/spotify', async actual => ({
  ...(await actual<typeof import('@/lib/spotify')>()),
  getSpotifyArtistAlbums: async () => ({
    albums: [album],
    total: 1,
    complete: true,
  }),
  getSpotifyAlbums: async () => [album],
  getSpotifyTracks: async () => [],
}));
vi.mock('@/lib/dsp-enrichment/providers/musicbrainz', () => ({
  lookupMusicBrainzArtistsByUrl: h.byUrl,
  getMusicBrainzArtist: h.entry,
  isMusicBrainzAvailable: () => true,
}));
vi.mock('@sentry/nextjs', () => ({
  getClient: vi.fn(),
  logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() },
  addBreadcrumb: vi.fn(),
  captureMessage: vi.fn(),
  captureException: vi.fn(),
  startSpan: (_: unknown, run: (span: unknown) => unknown) =>
    run({ setAttribute: vi.fn(), setStatus: vi.fn() }),
}));
vi.mock('@/lib/http/server-fetch', () => ({ serverFetch: h.wikidata }));

const channel = 'UC12345678901234567890Ab';
const youtube = 'https://www.youtube.com/channel/' + channel;
const soundcloud = 'https://soundcloud.com/fictionalsun';
const relation = (type: string, resource: string) => ({
  type,
  url: { resource },
});
const entry = {
  id: 'fictional-entry',
  name: artist.name,
  relations: [
    relation('streaming music', artist.url),
    relation('youtube', youtube),
    relation('soundcloud', soundcloud),
    relation('social network', 'https://www.instagram.com/onlyonesource'),
    relation('wikidata', 'https://www.wikidata.org/wiki/Q42'),
  ],
} as unknown as MusicBrainzArtist;
const agreement = Object.fromEntries(
  Object.entries({ P434: entry.id, P2397: channel, P3040: 'fictionalsun' }).map(
    ([key, value]) => [
      key,
      [{ rank: 'normal', mainsnak: { datavalue: { value } } }],
    ]
  )
);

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
}, 180000);
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await h.client.close();
});
beforeEach(async () => {
  h.after.length = 0;
  vi.stubEnv('DATABASE_URL', 'postgresql://localhost/in_memory');
  h.byUrl.mockReset().mockResolvedValue([{ id: entry.id, name: entry.name }]);
  h.entry.mockReset().mockResolvedValue(entry);
  h.wikidata.mockReset().mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({ entities: { Q42: { id: 'Q42', claims: agreement } } }),
  });
  await h.client.exec(
    'TRUNCATE ingestion_jobs,chat_messages,chat_conversations,creator_profiles,users CASCADE'
  );
});

/** Sign up through the real claim, then run the work it left for later. */
async function signUp(handle: string, followers: number) {
  h.reach.mockResolvedValue({ followers, name: artist.name });
  const [user] = await h.db
    .insert(users)
    .values({
      email: handle + '@fictionalsun.example',
      userStatus: 'waitlist_approved',
    })
    .returning();
  const [conversation] = await h.db
    .insert(chatConversations)
    .values({ userId: user.id, sessionId: handle })
    .returning();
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
    conversationId: conversation.id,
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
    userId: user.id,
    conversationId: conversation.id,
    ipAddress: null,
    userAgent: null,
  });
  if (!profileId) throw new Error('Missing test profile');
  expect(h.byUrl).not.toHaveBeenCalled();
  for (const task of h.after.splice(0)) await task();
  expect(
    await h.db
      .select()
      .from(discogReleases)
      .where(eq(discogReleases.creatorProfileId, profileId))
  ).toHaveLength(1);
  return profileId;
}
const jobs = (jobType: string) =>
  h.db.select().from(ingestionJobs).where(eq(ingestionJobs.jobType, jobType));
async function runAccountSearch() {
  const queued = await jobs('private_artist_links');
  expect(queued).toHaveLength(1);
  return processJob(h.db as never, queued[0]);
}
const found = (profileId: string) =>
  h.db
    .select()
    .from(socialLinks)
    .where(
      and(
        eq(socialLinks.creatorProfileId, profileId),
        eq(socialLinks.verificationStatus, 'verified')
      )
    );

it('gives an ordinary sign-up the accounts two sources agree on, without an identity', async () => {
  const profileId = await signUp('linkmoon', 600);
  expect(SELF_MANAGED_JOB_TYPES.has('private_artist_links')).toBe(true);
  // Found while they were still setting up, before the queue ever ran.
  const links = await found(profileId);
  expect(h.byUrl).toHaveBeenCalledExactlyOnceWith(artist.url);
  expect(links.map(link => link.url).sort()).toEqual([soundcloud, youtube]);
  // The video import reads exactly this evidence.
  expect(links.find(link => link.platform === 'youtube')?.evidence).toEqual({
    sources: [
      artist.id,
      'artist_discovery_musicbrainz',
      'artist_discovery_wikidata',
    ],
    signals: ['youtube:channel:' + channel],
  });
  const [profile] = await h.db.select().from(creatorProfiles);
  expect(profile).toMatchObject({ spotifyId: null, isVerified: false });
  const page = await getProfileAndLinks('linkmoon');
  expect(JSON.stringify(page)).toContain(soundcloud);
  expect(await runAccountSearch()).toMatchObject({ added: 0 });
  expect(await found(profileId)).toHaveLength(2);
});

it.each([
  ['nothing is listed', () => h.byUrl.mockResolvedValue([])],
  [
    'two artists share the page',
    () => h.byUrl.mockResolvedValue([entry, { ...entry, id: 'namesake' }]),
  ],
  [
    'the entry names a second Spotify artist',
    () =>
      h.entry.mockResolvedValue({
        ...entry,
        relations: [
          ...(entry.relations ?? []),
          relation(
            'streaming music',
            'https://open.spotify.com/artist/2222222222222222222222'
          ),
        ],
      }),
  ],
  [
    'the second source has no page',
    () => h.wikidata.mockResolvedValue({ ok: false, status: 404 }),
  ],
])('adds nothing when %s', async (_name, arrange) => {
  arrange();
  const profileId = await signUp('quietlink', 600);
  expect(await runAccountSearch()).toMatchObject({ added: 0 });
  expect(await found(profileId)).toEqual([]);
});

it.each([
  ['MusicBrainz', () => h.byUrl.mockRejectedValue(new Error('down'))],
  ['Wikidata', () => h.wikidata.mockResolvedValue({ ok: false, status: 503 })],
])(
  'keeps the songs and tries again later while %s is down',
  async (_name, arrange) => {
    arrange();
    const profileId = await signUp('stormlink', 600);
    await expect(runAccountSearch()).rejects.toThrow(IngestionRetryLaterError);
    expect(await found(profileId)).toEqual([]);
  }
);

it('finds the accounts from the queue once the source is back', async () => {
  h.byUrl.mockRejectedValueOnce(new Error('down'));
  const profileId = await signUp('calmlink', 600);
  expect(await found(profileId)).toEqual([]);
  expect(await runAccountSearch()).toMatchObject({ added: 2 });
  expect(await found(profileId)).toHaveLength(2);
});

const decide = (profileId: string, decision: 'approve' | 'reject') =>
  decideClaimVerification({
    profileId,
    decision,
    decidedBy: null,
    fromCard: true,
  });

it('removes the accounts with the songs when a claim is rejected', async () => {
  const profileId = await signUp('wronglink', 50000);
  expect(await found(profileId)).toHaveLength(2);
  await decide(profileId, 'reject');
  expect(await found(profileId)).toEqual([]);
});

it('adds nothing when the claim is rejected during the search', async () => {
  h.byUrl.mockResolvedValueOnce([]);
  const profileId = await signUp('racelink', 50000);
  h.entry.mockImplementation(async () => {
    await decide(profileId, 'reject');
    return entry;
  });
  expect(await runAccountSearch()).toMatchObject({ added: 0 });
  expect(await found(profileId)).toEqual([]);
});

it('starts the full search once ownership is approved', async () => {
  const profileId = await signUp('provenlink', 50000);
  await decide(profileId, 'approve');
  const [queued] = await jobs('dsp_artist_discovery');
  expect(queued.payload).toMatchObject({
    creatorProfileId: profileId,
    spotifyArtistId: artist.id,
    targetProviders: ['apple_music', 'deezer', 'musicbrainz'],
  });
  // The sign-up search stands down: the claim is no longer pending.
  expect(await runAccountSearch()).toMatchObject({ added: 0 });
});

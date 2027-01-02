import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  it,
  vi,
} from 'vitest';
import { socialLinks } from '@/lib/db/schema/links';
import { youtubeVideos } from '@/lib/db/schema/youtube-library';
import { getPublicArtistVideos } from '@/lib/youtube-library/public-artist-videos';
import {
  createMigratedPglite,
  insertRow,
} from '../../helpers/ledger-race-pglite';

const fixture = vi.hoisted(() => ({
  enabled: true,
  select: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({ db: { select: fixture.select } }));
vi.mock('@/lib/youtube/resolve-channel', () => ({
  hasYouTubeDataApiKey: () => fixture.enabled,
}));

let store: Awaited<ReturnType<typeof createMigratedPglite>>;
const creatorProfileId = '8473a72f-51a0-4ce0-8739-4fac55551111';
const channelId = 'UCabcdefghijklmnopqrstuv';
const sources = ['artist_discovery_musicbrainz', 'artist_discovery_wikidata'];
const signals = [`youtube:channel:${channelId}`];
const now = new Date('2026-12-27T00:00:00Z');
const read = () => getPublicArtistVideos(creatorProfileId);

beforeAll(async () => {
  store = await createMigratedPglite();
  await insertRow(store.client, 'creator_profiles', {
    id: creatorProfileId,
    is_public: true,
  });
}, 120_000);

afterAll(async () => store.client.close());
afterEach(() => {
  vi.useRealTimers();
});
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
  fixture.enabled = true;
  fixture.select.mockReset().mockImplementation(store.db.select.bind(store.db));
  await store.client.exec(
    'DELETE FROM social_links; DELETE FROM youtube_videos'
  );
  await store.db.insert(socialLinks).values([
    {
      creatorProfileId,
      platform: 'youtube',
      platformType: 'social',
      url: `https://www.youtube.com/channel/${channelId}`,
      verificationStatus: 'verified',
      evidence: { sources, signals },
      sourceType: 'ingested',
    },
  ]);
  const video = {
    creatorProfileId,
    channelId,
    title: 'Ferry Lights',
    durationSeconds: 155,
    publishedAt: now,
    lastSyncedAt: now,
    url: 'https://example.invalid/not-a-watch-link',
    privacyStatus: 'public',
  };
  await store.db.insert(youtubeVideos).values([
    {
      ...video,
      videoId: 'new00000001',
      privacyStatus: 'public_staged',
      currentThumbnails: {
        medium: { url: 'https://i.ytimg.com/vi/new00000001/mqdefault.jpg' },
      },
    },
    {
      ...video,
      videoId: 'old00000001',
      publishedAt: new Date('2026-12-17T00:00:00Z'),
      currentThumbnails: { high: { url: 'https://example.invalid/pixel' } },
    },
    { ...video, videoId: 'off00000001', privacyStatus: 'private' },
    { ...video, videoId: 'off00000002', privacyStatus: 'unlisted' },
    { ...video, videoId: 'off00000003', privacyStatus: 'removed' },
    { ...video, videoId: 'off00000004', privacyStatus: null },
    { ...video, videoId: 'off00000005', channelId: channelId.toUpperCase() },
    {
      ...video,
      videoId: 'off00000006',
      creatorProfileId: '7473a72f-51a0-4ce0-8739-4fac55551111',
    },
    {
      ...video,
      videoId: 'off00000007',
      lastSyncedAt: new Date('2026-11-29T00:00:00Z'),
    },
  ]);
});

it('reads only fresh public uploads from the proven owner in one query', async () => {
  const videos = await read();
  expect(fixture.select).toHaveBeenCalledOnce();
  expect(videos.map(v => v.id)).toEqual(['new00000001', 'old00000001']);
  expect(videos[0]).toEqual({
    id: 'new00000001',
    title: 'Ferry Lights',
    durationSeconds: 155,
    publishedAt: now.toISOString(),
    thumbnail: 'https://i.ytimg.com/vi/new00000001/mqdefault.jpg',
  });
  expect(videos[1].thumbnail).toBeNull();
});

it('shows a page without videos when there is no key or the database fails', async () => {
  fixture.enabled = false;
  expect(await read()).toEqual([]);
  expect(fixture.select).not.toHaveBeenCalled();
  fixture.enabled = true;
  fixture.select.mockImplementationOnce(() => {
    throw new Error('unavailable');
  });
  expect(await read()).toEqual([]);
});

it.each([
  [
    'one source is missing',
    { evidence: { sources: ['artist_discovery_musicbrainz'], signals } },
  ],
  [
    'the proof names another channel',
    { evidence: { sources, signals: [signals[0].toLowerCase()] } },
  ],
  ['the link is unverified', { verificationStatus: 'unverified' }],
  ['the artist removed the link', { isActive: false }],
])('shows nothing when %s', async (_name, change) => {
  await store.db.update(socialLinks).set(change);
  expect(await read()).toEqual([]);
});

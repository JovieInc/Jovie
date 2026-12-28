// @vitest-environment node
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { ingestionJobs } from '@/lib/db/schema/ingestion';
import { socialLinks } from '@/lib/db/schema/links';
import { youtubeVideos } from '@/lib/db/schema/youtube-library';
import {
  processPublicUploadPage,
  refreshPublicUploads,
} from '@/lib/youtube-library/public-uploads';
import { listVideosForLibraryProjection } from '@/lib/youtube-library/queries';
import { drizzleYouTubeLibraryRepository } from '@/lib/youtube-library/repository';
import { createMigratedPglite } from '../../helpers/ledger-race-pglite';

const fixture = vi.hoisted(() => ({
  fetch: vi.fn(),
  store: null as Awaited<ReturnType<typeof createMigratedPglite>> | null,
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({
  get db() {
    return fixture.store?.db;
  },
}));
vi.mock('@/lib/http/server-fetch', () => ({ serverFetch: fixture.fetch }));
vi.mock('@/lib/error-tracking', () => ({ captureError: vi.fn() }));
vi.mock('@/lib/youtube-library/refresh-authority', () => ({
  canRefreshYouTubeChannel: vi.fn(),
}));

const now = new Date('2026-12-27T12:00:00Z');
const day = 86_400_000;
const creatorProfileId = '8473a72f-51a0-4ce0-8739-4facfd89a7a5';
const channelId = 'UC12345678901234567890Ab';
const uploads = 'UU12345678901234567890Ab';
const evidence = {
  sources: ['artist_discovery_musicbrainz', 'artist_discovery_wikidata'],
  signals: [`youtube:channel:${channelId}`],
};
const channelAnswer = {
  items: [{ id: channelId, contentDetails: { relatedPlaylists: { uploads } } }],
};
const firstPage = {
  nextPageToken: 'next+page=',
  items: [
    { contentDetails: { videoId: 'new' } },
    { contentDetails: { videoId: 'new' } },
    { contentDetails: { videoId: 'private' } },
    { contentDetails: { videoId: 'other' } },
    { contentDetails: { videoId: 'unknown' } },
  ],
};
const video = {
  id: 'new',
  snippet: {
    title: 'New',
    channelId,
    publishedAt: '2026-09-01T00:00:00Z',
    thumbnails: { maxres: { url: 'https://i/new.jpg' } },
  },
  contentDetails: { duration: 'PT3M15S' },
  status: { privacyStatus: 'public' },
};
const details = {
  items: [
    video,
    { ...video, id: 'private', status: { privacyStatus: 'private' } },
    { ...video, id: 'unknown', status: {} },
    { ...video, id: 'other', snippet: { channelId: 'different' } },
    { ...video, id: 'not-in-playlist' },
  ],
};

function answers(...responses: unknown[]) {
  for (const response of responses) {
    fixture.fetch.mockResolvedValueOnce(Response.json(response));
  }
}

function store() {
  if (!fixture.store) throw new Error('Missing test database');
  return fixture.store.db;
}

async function initialPage() {
  expect(await refreshPublicUploads(now)).toBe(1);
  const [job] = await store().select().from(ingestionJobs);
  expect(job.jobType).toBe('youtube_uploads_page');
  return job.payload;
}

beforeAll(async () => {
  fixture.store = await createMigratedPglite();
}, 120_000);
afterAll(async () => fixture.store?.client.close());
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
  vi.stubEnv('YOUTUBE_DATA_API_KEY', 'offline-fixture');
  fixture.fetch.mockReset();
  await fixture.store?.client.exec(
    'DELETE FROM youtube_videos; DELETE FROM ingestion_jobs; DELETE FROM social_links'
  );
  await store()
    .insert(socialLinks)
    .values({
      creatorProfileId,
      platform: 'youtube',
      platformType: 'social',
      url: `https://www.youtube.com/channel/${channelId}`,
      verificationStatus: 'verified',
      evidence,
    });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('public upload ingestion', () => {
  it('resumes the uploads playlist once per cursor and keeps rows hidden', async () => {
    const first = await initialPage();
    expect(await refreshPublicUploads(now)).toBe(0);
    answers(channelAnswer, firstPage, details);
    expect(await processPublicUploadPage(first)).toEqual({ imported: 1 });
    const playlist = new URL(fixture.fetch.mock.calls[1][0]);
    expect(playlist.searchParams.get('maxResults')).toBe('50');
    expect(playlist.searchParams.get('playlistId')).toBe(uploads);
    answers(channelAnswer, firstPage, details);
    await processPublicUploadPage(first);
    const jobs = await store().select().from(ingestionJobs);
    expect(jobs).toHaveLength(2);
    const next = jobs.find(job => job.payload.pageToken)?.payload;
    answers(
      { items: [{ contentDetails: { videoId: 'old' } }] },
      { items: [{ ...video, id: 'old' }] }
    );
    await processPublicUploadPage(next);
    const request = new URL(fixture.fetch.mock.calls[6][0]);
    expect(request.searchParams.get('pageToken')).toBe('next+page=');
    expect(fixture.fetch).toHaveBeenCalledTimes(8);
    const videos = await store().select().from(youtubeVideos);
    expect(videos.map(v => v.videoId).sort()).toEqual(['new', 'old']);
    expect(videos[0]).toMatchObject({ channelId, durationSeconds: 195 });
    expect(await listVideosForLibraryProjection({ creatorProfileId })).toEqual(
      []
    );
  });

  it('rejects single-source, reassigned and revoked proof', async () => {
    const first = await initialPage();
    await store()
      .update(socialLinks)
      .set({ evidence: { sources: [] } });
    expect(await processPublicUploadPage(first)).toEqual({ skipped: true });
    await store()
      .update(socialLinks)
      .set({
        evidence,
        url: `https://youtube.com/channel/${channelId.replace('Ab', 'ab')}`,
      });
    expect(await processPublicUploadPage(first)).toEqual({ skipped: true });
    expect(fixture.fetch).not.toHaveBeenCalled();
    await store()
      .update(socialLinks)
      .set({
        url: `https://youtube.com/channel/${channelId}`,
      });
    answers(channelAnswer, firstPage);
    fixture.fetch.mockImplementationOnce(async () => {
      await store().update(socialLinks).set({ isActive: false });
      return Response.json(details);
    });
    expect(await processPublicUploadPage(first)).toEqual({ skipped: true });
    expect(await store().select().from(youtubeVideos)).toHaveLength(0);
    expect(await store().select().from(ingestionJobs)).toHaveLength(1);
  });

  it('retries a failed page without advancing the cursor', async () => {
    const first = await initialPage();
    answers(channelAnswer);
    fixture.fetch.mockResolvedValueOnce(new Response(null, { status: 503 }));
    await expect(processPublicUploadPage(first)).rejects.toThrow(
      'YouTube uploads page unavailable'
    );
    expect(await store().select().from(ingestionJobs)).toHaveLength(1);
    answers(channelAnswer, { items: [], nextPageToken: 'resume' });
    await processPublicUploadPage(first);
    expect(await store().select().from(ingestionJobs)).toHaveLength(2);
  });

  it('refreshes weekly, then expires only unowned fields even without a key', async () => {
    const first = await initialPage();
    await store().insert(youtubeVideos).values({
      creatorProfileId,
      channelId,
      videoId: 'owned',
      title: 'Owner title',
      url: 'https://www.youtube.com/watch?v=owned',
      privacyStatus: 'private',
      lastSyncedAt: now,
    });
    const page = {
      items: [...firstPage.items, { contentDetails: { videoId: 'owned' } }],
    };
    answers(channelAnswer, page, {
      items: [video, { ...video, id: 'owned' }],
    });
    await processPublicUploadPage(first);
    const week = new Date(now.getTime() + 7 * day);
    vi.setSystemTime(week);
    expect(await refreshPublicUploads(week)).toBe(1);
    const jobs = await store().select().from(ingestionJobs);
    answers(channelAnswer, page, {
      items: [{ ...video, snippet: { ...video.snippet, title: 'Updated' } }],
    });
    await processPublicUploadPage(
      jobs.find(job => job.payload.window !== first.window)?.payload
    );
    vi.stubEnv('YOUTUBE_DATA_API_KEY', '');
    fixture.fetch.mockClear();
    expect(await processPublicUploadPage(first)).toEqual({ skipped: true });
    expect(await refreshPublicUploads(new Date(now.getTime() + 30 * day))).toBe(
      0
    );
    const rows = await store().select().from(youtubeVideos);
    expect(rows.map(row => row.title).sort()).toEqual([
      'Owner title',
      'Updated',
    ]);
    await refreshPublicUploads(new Date(week.getTime() + 28 * day));
    expect(await store().select().from(youtubeVideos)).toMatchObject([
      { title: 'Owner title', privacyStatus: 'private' },
    ]);
    expect(fixture.fetch).not.toHaveBeenCalled();
  });

  it('removes a page that was saved while the artist unlinked the channel', async () => {
    const first = await initialPage();
    answers(channelAnswer, firstPage, details);
    const save = vi
      .spyOn(drizzleYouTubeLibraryRepository, 'upsertVideos')
      .mockImplementationOnce(async rows => {
        save.mockRestore();
        const saved = await drizzleYouTubeLibraryRepository.upsertVideos(rows);
        await store().delete(socialLinks);
        return saved;
      });
    expect(await processPublicUploadPage(first)).toEqual({ skipped: true });
    expect(await store().select().from(youtubeVideos)).toEqual([]);
    // No follow-up page is queued for a channel that is no longer linked.
    expect(await store().select().from(ingestionJobs)).toHaveLength(1);
  });
});

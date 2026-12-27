/**
 * YouTube Music lookup through the artist's auto-generated "Artist - Topic"
 * channel. The YouTube Data API has no ISRC search, so a match needs the exact
 * track title on a Topic channel named for the artist and a duration within
 * two seconds of the ISRC-verified recording. Off when YOUTUBE_DATA_API_KEY is
 * unset.
 */

const YOUTUBE_DATA_API = 'https://www.googleapis.com/youtube/v3';
const REQUEST_TIMEOUT_MS = 8_000;
const MAX_UPLOAD_PAGES = 10;
const MAX_TOPIC_CHANNELS = 3;
const DURATION_TOLERANCE_MS = 2_000;
const CACHE_TTL_MS = 10 * 60 * 1000;

export interface YouTubeTopicLookupInput {
  readonly artistName: string;
  readonly titles: readonly string[];
  readonly durationMs: number;
}

export interface YouTubeTopicMatch {
  readonly url: string;
  readonly videoId: string;
  readonly channelId: string;
}

interface TopicUpload {
  readonly videoId: string;
  readonly title: string;
  readonly channelId: string;
}

interface LookupOptions {
  readonly fetcher?: typeof fetch;
  readonly apiKey?: string;
}

const uploadsCache = new Map<
  string,
  { expiresAt: number; uploads: Promise<TopicUpload[]> }
>();

export function isYouTubeTopicLookupAvailable(): boolean {
  return Boolean(process.env.YOUTUBE_DATA_API_KEY);
}

export function normalizeTopicTitle(value: string): string {
  return value
    .normalize('NFKC')
    .replaceAll(/[\u2018\u2019]/g, "'")
    .replaceAll(/[\u201C\u201D]/g, '"')
    .replaceAll(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function parseIsoDurationMs(iso: string): number | null {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso);
  if (!match) return null;
  const [, hours = '0', minutes = '0', seconds = '0'] = match;
  return (Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds)) * 1000;
}

async function readYouTube(
  path: string,
  params: Record<string, string>,
  options: Required<LookupOptions>
): Promise<Record<string, unknown>> {
  const url = new URL(`${YOUTUBE_DATA_API}/${path}`);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  url.searchParams.set('key', options.apiKey);
  const response = await options.fetcher(url.toString(), {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: { accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(`YouTube Data API ${path} returned ${response.status}`);
  }
  return (await response.json()) as Record<string, unknown>;
}

interface YouTubeItem {
  readonly id?: string | { readonly channelId?: string };
  readonly snippet?: {
    readonly title?: unknown;
    readonly channelId?: unknown;
    readonly resourceId?: { readonly videoId?: unknown };
  };
  readonly contentDetails?: {
    readonly duration?: unknown;
    readonly relatedPlaylists?: { readonly uploads?: unknown };
  };
}

function items(payload: Record<string, unknown>): YouTubeItem[] {
  return Array.isArray(payload.items) ? (payload.items as YouTubeItem[]) : [];
}

async function findTopicChannelIds(
  artistName: string,
  options: Required<LookupOptions>
): Promise<string[]> {
  const expected = normalizeTopicTitle(`${artistName} - Topic`);
  const payload = await readYouTube(
    'search',
    {
      part: 'snippet',
      type: 'channel',
      q: `${artistName} - Topic`,
      maxResults: '10',
    },
    options
  );
  const ids = new Set<string>();
  for (const item of items(payload)) {
    const title = item.snippet?.title;
    const channelId =
      typeof item.id === 'object' ? item.id.channelId : item.snippet?.channelId;
    if (
      typeof title === 'string' &&
      typeof channelId === 'string' &&
      normalizeTopicTitle(title) === expected
    ) {
      ids.add(channelId);
    }
  }
  return [...ids].slice(0, MAX_TOPIC_CHANNELS);
}

async function listChannelUploads(
  channelId: string,
  options: Required<LookupOptions>
): Promise<TopicUpload[]> {
  const channel = await readYouTube(
    'channels',
    { part: 'contentDetails', id: channelId },
    options
  );
  const playlistId =
    items(channel)[0]?.contentDetails?.relatedPlaylists?.uploads;
  if (typeof playlistId !== 'string') return [];

  const uploads: TopicUpload[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < MAX_UPLOAD_PAGES; page++) {
    const payload = await readYouTube(
      'playlistItems',
      {
        part: 'snippet',
        playlistId,
        maxResults: '50',
        ...(pageToken ? { pageToken } : {}),
      },
      options
    );
    for (const item of items(payload)) {
      const videoId = item.snippet?.resourceId?.videoId;
      const title = item.snippet?.title;
      if (typeof videoId === 'string' && typeof title === 'string') {
        uploads.push({ videoId, title, channelId });
      }
    }
    pageToken =
      typeof payload.nextPageToken === 'string'
        ? payload.nextPageToken
        : undefined;
    if (!pageToken) break;
  }
  return uploads;
}

async function loadTopicUploads(
  artistName: string,
  options: Required<LookupOptions>
): Promise<TopicUpload[]> {
  const channelIds = await findTopicChannelIds(artistName, options);
  const perChannel = await Promise.all(
    channelIds.map(channelId => listChannelUploads(channelId, options))
  );
  return perChannel.flat();
}

function topicUploads(
  artistName: string,
  options: Required<LookupOptions>,
  cacheable: boolean
): Promise<TopicUpload[]> {
  if (!cacheable) return loadTopicUploads(artistName, options);
  const key = normalizeTopicTitle(artistName);
  const now = Date.now();
  const cached = uploadsCache.get(key);
  if (cached && cached.expiresAt > now) return cached.uploads;
  const uploads = loadTopicUploads(artistName, options);
  uploadsCache.set(key, { expiresAt: now + CACHE_TTL_MS, uploads });
  uploads.catch(() => uploadsCache.delete(key));
  return uploads;
}

/**
 * Find the single Topic-channel upload for a recording. Returns null when no
 * upload matches or when more than one does (namesake Topic channels, or
 * duplicate uploads), so an ambiguous match never becomes a link.
 */
export async function lookupYouTubeMusicTopicTrack(
  input: YouTubeTopicLookupInput,
  options: LookupOptions = {}
): Promise<YouTubeTopicMatch | null> {
  const apiKey = options.apiKey ?? process.env.YOUTUBE_DATA_API_KEY;
  const artistName = input.artistName.trim();
  if (!apiKey || !artistName || input.durationMs <= 0) return null;
  const titles = new Set(input.titles.map(normalizeTopicTitle).filter(Boolean));
  if (titles.size === 0) return null;

  const resolved = { apiKey, fetcher: options.fetcher ?? fetch };
  const uploads = await topicUploads(artistName, resolved, !options.fetcher);
  const titleMatches = uploads.filter(upload =>
    titles.has(normalizeTopicTitle(upload.title))
  );
  if (titleMatches.length === 0) return null;

  const videos = await readYouTube(
    'videos',
    {
      part: 'contentDetails',
      id: titleMatches
        .slice(0, 50)
        .map(upload => upload.videoId)
        .join(','),
    },
    resolved
  );
  const durationById = new Map<string, number>();
  for (const video of items(videos)) {
    const duration = video.contentDetails?.duration;
    const durationMs =
      typeof duration === 'string' ? parseIsoDurationMs(duration) : null;
    if (typeof video.id === 'string' && durationMs !== null) {
      durationById.set(video.id, durationMs);
    }
  }
  const matches = titleMatches.filter(upload => {
    const durationMs = durationById.get(upload.videoId);
    return (
      durationMs !== undefined &&
      Math.abs(durationMs - input.durationMs) <= DURATION_TOLERANCE_MS
    );
  });
  const distinct = new Map(matches.map(match => [match.videoId, match]));
  if (distinct.size !== 1) return null;
  const [match] = [...distinct.values()];
  if (!match) return null;
  return {
    url: `https://music.youtube.com/watch?v=${match.videoId}`,
    videoId: match.videoId,
    channelId: match.channelId,
  };
}

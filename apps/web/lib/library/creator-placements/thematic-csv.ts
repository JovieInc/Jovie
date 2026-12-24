import { parse } from 'csv-parse/sync';

/**
 * Pure parser for user-supplied Thematic creator-placement exports
 * (JOV-17734). It never fetches anything: URLs are validated and rebuilt from
 * the video ID so stored links are canonical, and malformed rows are rejected
 * with a reason instead of being silently dropped.
 */

export const THEMATIC_SOURCE = 'thematic';
export const MAX_THEMATIC_CSV_BYTES = 3 * 1024 * 1024;
export const MAX_THEMATIC_ROWS = 20_000;

const YOUTUBE_VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;
const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
]);
const ISRC = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/;

type Field =
  | 'song'
  | 'artist'
  | 'isrc'
  | 'platform'
  | 'videoUrl'
  | 'videoId'
  | 'videoTitle'
  | 'channelId'
  | 'channelName'
  | 'channelUrl'
  | 'publishedAt'
  | 'views'
  | 'observedAt'
  | 'status';

const HEADER_ALIASES: Record<Field, readonly string[]> = {
  song: ['song', 'song title', 'song name', 'track', 'track title', 'music'],
  artist: ['artist', 'artist name', 'song artist'],
  isrc: ['isrc', 'song isrc'],
  platform: ['platform', 'network'],
  videoUrl: ['video url', 'url', 'video link', 'link', 'youtube url'],
  videoId: ['video id', 'youtube video id', 'youtube id'],
  videoTitle: ['video title', 'video name', 'title'],
  channelId: ['channel id', 'youtube channel id'],
  channelName: ['channel', 'channel name', 'creator', 'creator name'],
  channelUrl: ['channel url', 'channel link', 'creator url'],
  publishedAt: [
    'published',
    'published at',
    'publish date',
    'published date',
    'date published',
    'upload date',
  ],
  views: ['views', 'view count', 'video views'],
  observedAt: ['observed at', 'date observed', 'snapshot date', 'report date'],
  status: ['status', 'availability', 'video status'],
};

export type ThematicRejectReason =
  | 'missing_song'
  | 'missing_video'
  | 'unsafe_url'
  | 'unsupported_platform'
  | 'invalid_video_id';

export interface ThematicPlacementRow {
  readonly line: number;
  readonly songKey: string;
  readonly songTitle: string;
  readonly artist: string | null;
  readonly isrc: string | null;
  readonly platform: 'youtube';
  readonly videoId: string;
  readonly videoUrl: string;
  readonly videoTitle: string | null;
  readonly channelId: string | null;
  readonly channelName: string | null;
  readonly publishedAt: string | null;
  readonly viewCount: number | null;
  readonly observedAt: string | null;
  readonly availability: 'available' | 'unavailable';
}

export interface ThematicParseResult {
  readonly rows: readonly ThematicPlacementRow[];
  readonly rejected: readonly {
    readonly line: number;
    readonly reason: ThematicRejectReason;
  }[];
  readonly duplicateRowCount: number;
  readonly totalRowCount: number;
}

export class ThematicCsvError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ThematicCsvError';
  }
}

function normalizeHeader(value: string): string {
  return value
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/[^a-z0-9 ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function clean(value: string | undefined, max = 300): string | null {
  if (value == null) return null;
  const text = value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text ? text.slice(0, max) : null;
}

function mapHeaders(header: readonly string[]): Partial<Record<Field, number>> {
  const normalized = header.map(normalizeHeader);
  const mapping: Partial<Record<Field, number>> = {};
  for (const [field, aliases] of Object.entries(HEADER_ALIASES) as [
    Field,
    readonly string[],
  ][]) {
    const index = aliases
      .map(alias => normalized.indexOf(alias))
      .find(position => position >= 0);
    if (index !== undefined) mapping[field] = index;
  }
  return mapping;
}

export function normalizeIsrc(value: string | null): string | null {
  if (!value) return null;
  const isrc = value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return ISRC.test(isrc) ? isrc : null;
}

/** Returns the 11-character ID, or a reject reason for unsafe/foreign URLs. */
export function parseYouTubeVideoUrl(
  raw: string
): { readonly videoId: string } | { readonly reason: ThematicRejectReason } {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { reason: 'unsafe_url' };
  }
  if (
    (url.protocol !== 'https:' && url.protocol !== 'http:') ||
    url.username ||
    url.password ||
    url.port
  ) {
    return { reason: 'unsafe_url' };
  }
  const host = url.hostname.toLowerCase();
  if (!YOUTUBE_HOSTS.has(host)) return { reason: 'unsupported_platform' };
  const segments = url.pathname.split('/').filter(Boolean);
  const candidate =
    host === 'youtu.be'
      ? segments[0]
      : segments[0] === 'watch'
        ? url.searchParams.get('v')
        : ['shorts', 'embed', 'live', 'v'].includes(segments[0] ?? '')
          ? segments[1]
          : null;
  return candidate && YOUTUBE_VIDEO_ID.test(candidate)
    ? { videoId: candidate }
    : { reason: 'invalid_video_id' };
}

function parseChannelId(
  channelId: string | null,
  channelUrl: string | null
): string | null {
  if (channelId && YOUTUBE_CHANNEL_ID.test(channelId)) return channelId;
  if (!channelUrl) return null;
  try {
    const url = new URL(channelUrl);
    if (!YOUTUBE_HOSTS.has(url.hostname.toLowerCase())) return null;
    const [kind, id] = url.pathname.split('/').filter(Boolean);
    return kind === 'channel' && id && YOUTUBE_CHANNEL_ID.test(id) ? id : null;
  } catch {
    return null;
  }
}

/** ISO dates and US M/D/YYYY exports; anything else is treated as unknown. */
export function parseExportDate(value: string | null): string | null {
  if (!value) return null;
  const us = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const iso = us
    ? `${us[3]}-${us[1]?.padStart(2, '0')}-${us[2]?.padStart(2, '0')}`
    : value;
  if (!/^\d{4}-\d{2}-\d{2}([T ][\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/.test(iso)) {
    return null;
  }
  const date = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(date.getTime())) return null;
  const year = date.getUTCFullYear();
  return year >= 2005 && year <= 2100 ? date.toISOString() : null;
}

function parseViews(value: string | null): number | null {
  if (!value || !/^\d{1,3}(,?\d{3})*$|^\d+$/.test(value)) return null;
  const views = Number(value.replace(/,/g, ''));
  return Number.isSafeInteger(views) ? views : null;
}

const UNAVAILABLE =
  /\b(unavailable|private|deleted|removed|blocked|terminated)\b/i;

export function songKeyFor(input: {
  readonly isrc: string | null;
  readonly songTitle: string;
  readonly artist: string | null;
}): string {
  if (input.isrc) return `isrc:${input.isrc}`;
  const title = input.songTitle.toLowerCase().replace(/\s+/g, ' ').trim();
  const artist = (input.artist ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
  return `title:${title}|${artist}`;
}

export function parseThematicCsv(text: string): ThematicParseResult {
  if (new TextEncoder().encode(text).length > MAX_THEMATIC_CSV_BYTES) {
    throw new ThematicCsvError('File is larger than 3 MB');
  }
  let records: string[][];
  try {
    records = parse(text, {
      bom: true,
      relax_column_count: true,
      skip_empty_lines: true,
      max_record_size: 64 * 1024,
      to: MAX_THEMATIC_ROWS + 2,
    }) as string[][];
  } catch {
    throw new ThematicCsvError('File is not a readable CSV');
  }
  const [header, ...body] = records;
  if (!header) throw new ThematicCsvError('File has no header row');
  if (body.length > MAX_THEMATIC_ROWS) {
    throw new ThematicCsvError(`File has more than ${MAX_THEMATIC_ROWS} rows`);
  }
  const columns = mapHeaders(header);
  if (columns.song === undefined) {
    throw new ThematicCsvError('No song column found');
  }
  if (columns.videoUrl === undefined && columns.videoId === undefined) {
    throw new ThematicCsvError('No video URL or video ID column found');
  }

  const rows = new Map<string, ThematicPlacementRow>();
  const rejected: { line: number; reason: ThematicRejectReason }[] = [];
  let duplicateRowCount = 0;
  body.forEach((record, index) => {
    const line = index + 2;
    const get = (field: Field, max?: number) => {
      const position = columns[field];
      return position === undefined ? null : clean(record[position], max);
    };
    const songTitle = get('song');
    if (!songTitle) {
      rejected.push({ line, reason: 'missing_song' });
      return;
    }
    const platform = get('platform');
    if (platform && !/youtube/i.test(platform)) {
      rejected.push({ line, reason: 'unsupported_platform' });
      return;
    }
    const rawUrl = get('videoUrl', 2048);
    const rawId = get('videoId', 64);
    let videoId: string;
    if (rawUrl) {
      const parsed = parseYouTubeVideoUrl(rawUrl);
      if ('reason' in parsed) {
        rejected.push({ line, reason: parsed.reason });
        return;
      }
      if (rawId && rawId !== parsed.videoId) {
        rejected.push({ line, reason: 'invalid_video_id' });
        return;
      }
      videoId = parsed.videoId;
    } else if (rawId) {
      if (!YOUTUBE_VIDEO_ID.test(rawId)) {
        rejected.push({ line, reason: 'invalid_video_id' });
        return;
      }
      videoId = rawId;
    } else {
      rejected.push({ line, reason: 'missing_video' });
      return;
    }
    const artist = get('artist', 200);
    const isrc = normalizeIsrc(get('isrc', 32));
    const songKey = songKeyFor({ isrc, songTitle, artist });
    const status = get('status', 64);
    const row: ThematicPlacementRow = {
      line,
      songKey,
      songTitle,
      artist,
      isrc,
      platform: 'youtube',
      videoId,
      videoUrl: `https://www.youtube.com/watch?v=${videoId}`,
      videoTitle: get('videoTitle'),
      channelId: parseChannelId(get('channelId', 64), get('channelUrl', 2048)),
      channelName: get('channelName', 200),
      publishedAt: parseExportDate(get('publishedAt', 64)),
      viewCount: parseViews(get('views', 32)),
      observedAt: parseExportDate(get('observedAt', 64)),
      availability:
        status && UNAVAILABLE.test(status) ? 'unavailable' : 'available',
    };
    const key = `${songKey}\u0000${videoId}\u0000${row.observedAt ?? ''}`;
    if (rows.has(key)) duplicateRowCount += 1;
    rows.set(key, row);
  });

  return {
    rows: [...rows.values()],
    rejected,
    duplicateRowCount,
    totalRowCount: body.length,
  };
}

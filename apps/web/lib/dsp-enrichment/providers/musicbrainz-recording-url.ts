import 'server-only';

import type { MusicBrainzRecording } from '../types';
import {
  executeWithCircuitBreaker,
  isMusicBrainzId,
  MusicBrainzError,
  musicBrainzRequest,
  musicBrainzResponseId,
} from './musicbrainz';

const ISRC_PATTERN = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/;
const STOREFRONT_PREFIX = new RegExp(`^/intl-${'[a-z]'}+(?:-${'[a-z]'}+)*/`);
const APPLE_MUSIC_HOSTS = new Set([
  'music.apple.com',
  'itunes.apple.com',
  'geo.music.apple.com',
]);

export interface MusicBrainzUrlRecording {
  readonly id: string;
  readonly title: string;
  readonly artist: string;
  readonly artistId?: string;
  readonly isrcs: readonly string[];
  /** Recording length in milliseconds, when MusicBrainz sent one. */
  readonly durationMs?: number;
}

/**
 * The indexed recording for one DSP URL. Zero or several recordings abstain:
 * a URL is not a license to pick among them. ISRCs come from the recording
 * lookup, not from the URL relation stub.
 */
export async function lookupMusicBrainzRecordingsByUrl(
  resource: string,
  signal?: AbortSignal
): Promise<MusicBrainzUrlRecording[]> {
  let url: URL;
  try {
    url = new URL(resource);
  } catch {
    return [];
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port)
    return [];
  const resources = musicBrainzRecordingResources(url);
  if (resources.length === 0) return [];
  interface UrlHit {
    resource?: string;
    relations?: Array<{
      ended?: boolean;
      recording?: { id?: string };
    }>;
  }
  let response: UrlHit & { urls?: UrlHit[] };
  try {
    response = await executeWithCircuitBreaker(
      () =>
        musicBrainzRequest(
          `/url?${resources.map(value => `resource=${encodeURIComponent(value)}`).join('&')}&inc=recording-rels`,
          false,
          signal
        ),
      signal
    );
  } catch (error) {
    if (error instanceof MusicBrainzError && error.statusCode === 404)
      return [];
    throw error;
  }
  const hits = response.urls ?? [response];
  if (hits.some(hit => !hit.resource || !resources.includes(hit.resource))) {
    throw new MusicBrainzError(
      'Mismatched URL response',
      502,
      'INVALID_RESPONSE'
    );
  }
  const ids = [
    ...new Set(
      hits.flatMap(hit =>
        (hit.relations ?? []).flatMap(relation => {
          const id = relation.recording?.id;
          return !relation.ended && id && isMusicBrainzId(id)
            ? [id.toLowerCase()]
            : [];
        })
      )
    ),
  ];
  if (ids.length !== 1) return [];
  const recordingId = ids[0] ?? '';
  let detailResponse: Response | undefined;
  const detail = await executeWithCircuitBreaker(
    () =>
      musicBrainzRequest<MusicBrainzRecording>(
        `/recording/${encodeURIComponent(recordingId)}?inc=artist-credits+isrcs`,
        true,
        signal,
        value => {
          detailResponse = value;
        }
      ),
    signal
  );
  const responseId = musicBrainzResponseId(
    detailResponse,
    recordingId,
    'recording'
  );
  if (!responseId || detail.id?.toLowerCase() !== responseId) {
    throw new MusicBrainzError(
      'Mismatched recording response',
      502,
      'INVALID_RESPONSE'
    );
  }
  const credit =
    detail['artist-credit']?.find(item => item.name || item.artist?.name) ??
    detail['artist-credit']?.[0];
  const artist = credit?.name ?? credit?.artist?.name ?? '';
  const artistId = credit?.artist?.id;
  const title = detail.title?.trim() ?? '';
  if (!artist.trim() || !title) return [];
  const durationMs =
    typeof detail.length === 'number' &&
    Number.isFinite(detail.length) &&
    detail.length > 0
      ? detail.length
      : undefined;
  return [
    {
      id: responseId,
      title,
      artist: artist.trim(),
      ...(artistId && isMusicBrainzId(artistId)
        ? { artistId: artistId.toLowerCase() }
        : {}),
      ...(durationMs ? { durationMs } : {}),
      isrcs: [
        ...new Set(
          (detail.isrcs ?? [])
            .map(value => value.replace(/-/g, '').toUpperCase())
            .filter(value => ISRC_PATTERN.test(value))
        ),
      ],
    },
  ];
}

/** Indexed URL forms only. Share parameters and storefront aliases do not count. */
function musicBrainzRecordingResources(url: URL): string[] {
  if (APPLE_MUSIC_HOSTS.has(url.hostname)) {
    const album =
      /^\/(?:([a-z]{2})\/)?album\/(?:[^/]+\/)?(?:id)?([1-9]\d*)\/?$/.exec(
        url.pathname
      );
    const song =
      /^\/(?:([a-z]{2})\/)?song\/(?:[^/]+\/)?(?:id)?([1-9]\d*)\/?$/.exec(
        url.pathname
      );
    if (!album && !song) return [];
    const country = (album?.[1] ?? song?.[1] ?? 'us').toLowerCase();
    const trackId = url.searchParams.get('i') ?? song?.[2] ?? null;
    if (trackId && !/^[1-9]\d*$/.test(trackId)) return [];
    const albumId = album?.[2] ?? null;
    const resources = [
      ...(albumId && trackId
        ? [
            `https://music.apple.com/${country}/album/${albumId}?i=${trackId}`,
            `https://itunes.apple.com/${country}/album/id${albumId}?i=${trackId}`,
          ]
        : []),
      ...(trackId
        ? [
            `https://music.apple.com/${country}/song/${trackId}`,
            `https://itunes.apple.com/${country}/song/id${trackId}`,
          ]
        : []),
    ];
    return [...new Set(resources)];
  }
  if (url.hostname === 'open.spotify.com') {
    const id = /^\/track\/([A-Za-z0-9]{22})\/?$/.exec(
      url.pathname.replace(STOREFRONT_PREFIX, '/')
    )?.[1];
    return id ? [`https://open.spotify.com/track/${id}`] : [];
  }
  if (['deezer.com', 'www.deezer.com'].includes(url.hostname)) {
    const id = /^\/(?:[a-z]{2}\/)?track\/([1-9]\d*)\/?$/.exec(
      url.pathname
    )?.[1];
    return id ? [`https://www.deezer.com/track/${id}`] : [];
  }
  const youtubeId = youtubeVideoId(url);
  if (youtubeId) {
    return [
      `https://www.youtube.com/watch?v=${youtubeId}`,
      `https://music.youtube.com/watch?v=${youtubeId}`,
      `https://youtu.be/${youtubeId}`,
    ];
  }
  const tidalId = tidalTrackId(url);
  if (tidalId) {
    return [
      `https://tidal.com/track/${tidalId}`,
      `https://tidal.com/browse/track/${tidalId}`,
      `https://listen.tidal.com/track/${tidalId}`,
    ];
  }
  return [];
}

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

function youtubeVideoId(url: URL): string | null {
  const host = url.hostname.toLowerCase();
  if (host === 'youtu.be') {
    const [id, extra] = url.pathname.split('/').filter(Boolean);
    return id && !extra && YOUTUBE_ID.test(id) ? id : null;
  }
  if (
    host === 'youtube.com' ||
    host === 'www.youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'music.youtube.com'
  ) {
    if (url.pathname !== '/watch') return null;
    const id = url.searchParams.get('v');
    return id && YOUTUBE_ID.test(id) ? id : null;
  }
  return null;
}

function tidalTrackId(url: URL): string | null {
  const host = url.hostname.toLowerCase();
  if (!['tidal.com', 'www.tidal.com', 'listen.tidal.com'].includes(host))
    return null;
  return (
    /^\/(?:browse\/)?track\/([1-9]\d*)\/?$/.exec(url.pathname)?.[1] ?? null
  );
}

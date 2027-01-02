import 'server-only';

import type { MusicBrainzUrlRecording } from '@/lib/dsp-enrichment/providers/musicbrainz-recording-url';
import type { MusicBrainzRecording } from '@/lib/dsp-enrichment/types';
import { confirmedCatalogArtist } from './catalog-artist';
import { sameCatalogArtist, sameCatalogName } from './catalog-names';
import {
  catalogIdentitySource,
  isCatalogProvider,
  UnsupportedCatalogSourceError,
} from './catalog-url';
import { confirmedRecordingIsrc } from './catalog-url-isrc';
import { type CatalogTrack, PROVENANCE_CONFIDENCE } from './in-house-contracts';
import { usableDuration } from './match-confidence';
import {
  matchesNumericId,
  readProviderJson,
  providerRecord as record,
} from './provider-response';

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function identifier(value: unknown, pattern: RegExp): string | null {
  const normalized = text(value)?.toUpperCase();
  return normalized && pattern.test(normalized) ? normalized : null;
}

/** Hydrate identities with existing official clients, never a pasted-URL seed. */
export async function verifyCatalogUrl(
  href: string,
  provider: string,
  kind: 'track' | 'album',
  territory?: string,
  callerSignal?: AbortSignal
): Promise<CatalogTrack | null> {
  const url = new URL(href);
  // An unimplemented verifier is unsupported input, never a retryable outage.
  if (!isCatalogProvider(provider))
    throw new UnsupportedCatalogSourceError(provider);
  const signal = callerSignal
    ? AbortSignal.any([AbortSignal.timeout(8_000), callerSignal])
    : AbortSignal.timeout(8_000);
  signal.throwIfAborted();
  if (catalogIdentitySource(provider) === 'musicbrainz_url') {
    if (provider !== 'youtube' && provider !== 'tidal') {
      throw new UnsupportedCatalogSourceError(provider);
    }
    return indexedUrlTrack(provider, href, kind, signal);
  }
  let item: Record<string, unknown> | null;
  let canonicalUrl: string;
  let title: unknown;
  let artist: unknown;
  let ids: Record<string, unknown> | null;
  if (provider === 'spotify') {
    const catalogPath = url.pathname.replace(/^\/intl-([a-z]{2})\//, '/');
    const id = catalogPath.match(
      new RegExp(`^/${kind}/([A-Za-z0-9]{22})/?$`)
    )?.[1];
    if (!id || url.hostname !== 'open.spotify.com') return null;
    const canonicalSpotifyUrl = `https://open.spotify.com/${kind}/${id}`;
    const { isSpotifyAvailable, spotifyClient } = await import(
      '@/lib/spotify/client'
    );
    signal.throwIfAborted();
    if (!isSpotifyAvailable()) {
      const indexed = await indexedSpotifyTrack(
        canonicalSpotifyUrl,
        kind,
        signal
      );
      if (indexed) return indexed;
      throw new Error('Spotify catalog source unavailable');
    }
    let payload: unknown;
    try {
      payload = await spotifyClient.requestJson<unknown>(
        `/${kind}s/${id}${territory ? `?market=${territory.toUpperCase()}` : ''}`,
        { signal, redirect: 'error' }
      );
    } catch (error) {
      signal.throwIfAborted();
      if (record(error)?.status === 404) return null;
      const indexed = await indexedSpotifyTrack(
        canonicalSpotifyUrl,
        kind,
        signal
      );
      if (indexed) return indexed;
      throw error;
    }
    signal.throwIfAborted();
    item = record(payload);
    if (!item) throw new Error('Invalid Spotify catalog response');
    const linked = record(item.linked_from);
    const validId =
      typeof item.id === 'string' && /^[A-Za-z0-9]{22}$/.test(item.id);
    if (
      !validId ||
      item.type !== kind ||
      (item.id !== id &&
        !(kind === 'track' && linked?.id === id && linked.type === 'track'))
    )
      return null;
    if (item.is_playable === false) return null;
    title = item.name;
    artist = Array.isArray(item.artists) ? record(item.artists[0])?.name : null;
    ids = record(item.external_ids);
    canonicalUrl = `https://open.spotify.com/${kind}/${item.id}`;
  } else if (provider === 'apple_music') {
    if (url.hostname !== 'music.apple.com') return null;
    const match = url.pathname.match(
      /^\/([a-z]{2})\/(album|song)\/(?:[^/]+\/)?(?:id)?([1-9]\d*)\/?$/
    );
    if (!match || (kind === 'album' && match[2] !== 'album')) return null;
    const id =
      kind === 'track' && match[2] === 'album'
        ? url.searchParams.get('i')
        : match[3];
    if (!id || !/^[1-9]\d*$/.test(id)) return null;
    const country = (territory ?? match[1]).toLowerCase();
    const payload = await readProviderJson(
      `https://itunes.apple.com/lookup?id=${id}&entity=${kind === 'track' ? 'song' : 'album'}&country=${country}`,
      signal
    );
    if (payload === undefined) return null;
    const rows = record(payload)?.results;
    if (!Array.isArray(rows)) throw new Error('Invalid Apple catalog response');
    item =
      rows
        .map(record)
        .find(
          row =>
            row &&
            (kind === 'track'
              ? row.wrapperType === 'track' &&
                row.kind === 'song' &&
                matchesNumericId(row.trackId, id)
              : row.wrapperType === 'collection' &&
                row.collectionType === 'Album' &&
                matchesNumericId(row.collectionId, id))
        ) ?? null;
    if (!item) return null;
    title = kind === 'track' ? item.trackName : item.collectionName;
    artist = item.artistName;
    ids = item;
    if (kind === 'track') {
      const albumId = item.collectionId;
      if (
        typeof albumId !== 'number' ||
        !Number.isSafeInteger(albumId) ||
        albumId <= 0
      )
        return null;
      canonicalUrl = `https://music.apple.com/${country}/album/${albumId}?i=${id}`;
    } else canonicalUrl = `https://music.apple.com/${country}/album/${id}`;
  } else if (provider === 'deezer') {
    const id = url.pathname.match(
      new RegExp(`^/(?:[a-z]{2}/)?${kind}/([1-9]\\d*)/?$`)
    )?.[1];
    if (!id || !['deezer.com', 'www.deezer.com'].includes(url.hostname))
      return null;
    const payload = await readProviderJson(
      `https://api.deezer.com/${kind}/${id}`,
      signal
    );
    if (payload === undefined) return null;
    item = record(payload);
    if (!item) throw new Error('Invalid Deezer catalog response');
    if ('error' in item) {
      const error = record(item.error);
      if (error?.type === 'DataException' && error.code === 800) return null;
      throw new Error('Deezer catalog source failed');
    }
    if (
      !matchesNumericId(item.id, id) ||
      item.type !== kind ||
      item.readable === false
    )
      return null;
    title = item.title;
    artist = record(item.artist)?.name;
    ids = item;
    canonicalUrl = `https://www.deezer.com/${kind}/${id}`;
  } else throw new UnsupportedCatalogSourceError(provider);
  const name = text(title);
  const artistName = text(artist);
  if (!name || !artistName) return null;
  const durationMs = kind === 'track' ? catalogDurationMs(item) : undefined;
  return {
    provider,
    title: name,
    artist: artistName,
    url: canonicalUrl,
    isrc:
      kind === 'track'
        ? identifier(ids?.isrc, /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/)
        : null,
    upc:
      kind === 'album' ? identifier(ids?.upc, /^(?:\d{8}|\d{12,14})$/) : null,
    ...(durationMs ? { durationMs } : {}),
    provenance: 'input_url',
    confidence: PROVENANCE_CONFIDENCE.input_url,
  };
}

/**
 * Spotify's Web API is the official read. When it is down, an indexed
 * recording still names the song. Several ISRCs stay unresolved unless Deezer
 * confirms exactly one for the same artist, title and duration. The ISRC
 * stays off this row so the resolver can adopt it without fanning out a
 * different release.
 */
async function indexedSpotifyTrack(
  href: string,
  kind: 'track' | 'album',
  signal: AbortSignal
): Promise<CatalogTrack | null> {
  if (kind !== 'track') return null;
  const { lookupMusicBrainzRecordingsByUrl } = await import(
    '@/lib/dsp-enrichment/providers/musicbrainz-recording-url'
  );
  const recordings = await lookupMusicBrainzRecordingsByUrl(href, signal);
  const row = recordings.length === 1 ? recordings[0] : undefined;
  if (!row) return null;
  if (row.isrcs.length !== 1) {
    // A single ISRC is the song. Several are releases: keep the recording
    // only when Deezer names exactly one for this artist, title and duration.
    if (!(await confirmedRecordingIsrc(row, signal))) return null;
  }
  return {
    provider: 'spotify',
    title: row.title,
    artist: row.artist,
    url: href,
    isrc: null,
    upc: null,
    provenance: 'musicbrainz_url_rel',
    confidence: PROVENANCE_CONFIDENCE.musicbrainz_url_rel,
  };
}

async function indexedUrlTrack(
  provider: 'youtube' | 'tidal',
  href: string,
  kind: 'track' | 'album',
  signal: AbortSignal
): Promise<CatalogTrack | null> {
  if (kind !== 'track') return null;
  const { lookupMusicBrainzRecordingsByUrl } = await import(
    '@/lib/dsp-enrichment/providers/musicbrainz-recording-url'
  );
  const recordings = await lookupMusicBrainzRecordingsByUrl(href, signal);
  const row = recordings.length === 1 ? recordings[0] : undefined;
  const isrc = row?.isrcs.length === 1 ? row.isrcs[0] : undefined;
  if (!row || !isrc) return null;
  if (!(await confirmIndexedIsrc(isrc, row, signal))) return null;
  return {
    provider,
    title: row.title,
    artist: row.artist,
    url: href,
    isrc: null,
    upc: null,
    provenance: 'musicbrainz_url_rel',
    confidence: PROVENANCE_CONFIDENCE.musicbrainz_url_rel,
  };
}

async function confirmIndexedIsrc(
  isrc: string,
  row: MusicBrainzUrlRecording,
  signal: AbortSignal
): Promise<boolean> {
  const { lookupAppleMusicByIsrcOutcome, lookupSpotifyByIsrcOutcome } =
    await import('@/lib/discography/provider-links');
  for (const lookup of [
    lookupAppleMusicByIsrcOutcome,
    lookupSpotifyByIsrcOutcome,
  ]) {
    signal.throwIfAborted();
    const outcome = await lookup(isrc, { signal });
    if (outcome.status !== 'ok') continue;
    const match = outcome.value;
    if (!match.isrc) continue;
    return (
      match.isrc === isrc &&
      !!match.trackName &&
      !!match.artistName &&
      sameCatalogName(match.trackName, row.title) &&
      confirmedCatalogArtist(match.artistName, row.artist, row.artistId, signal)
    );
  }
  if (!usableDuration(row.durationMs)) return false;
  const { musicBrainzRequest, executeWithCircuitBreaker } = await import(
    '@/lib/dsp-enrichment/providers/musicbrainz'
  );
  const { artistId } = row;
  const [exact, aliases] = await Promise.all([
    executeWithCircuitBreaker(
      () =>
        musicBrainzRequest<MusicBrainzRecording>(
          `/recording/${encodeURIComponent(row.id)}?inc=artist-credits+isrcs`,
          true,
          signal
        ),
      signal
    ),
    artistId && /[^\p{Script=Latin}\p{Script=Common}]/u.test(row.artist)
      ? import('@/lib/dsp-enrichment/providers/musicbrainz-artist-aliases')
          .then(module =>
            module.lookupMusicBrainzArtistNameAliases(artistId, signal)
          )
          .catch(() => [])
      : [],
  ]);
  const credit = exact?.['artist-credit']?.[0];
  return (
    !!exact &&
    exact.id === row.id &&
    exact.isrcs?.length === 1 &&
    exact.isrcs[0] === isrc &&
    exact.length === row.durationMs &&
    sameCatalogName(exact.title, row.title) &&
    !!credit &&
    (!row.artistId || row.artistId === credit.artist?.id) &&
    sameCatalogArtist(
      credit.name || credit.artist?.name || '',
      row.artist,
      aliases
    )
  );
}

function catalogDurationMs(
  item: Record<string, unknown> | null
): number | undefined {
  return (
    usableDuration(item?.trackTimeMillis) ??
    usableDuration(item?.duration_ms) ??
    usableDuration(item?.duration, 1_000)
  );
}

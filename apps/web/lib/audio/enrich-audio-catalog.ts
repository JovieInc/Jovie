import 'server-only';

import {
  getCachedIsrcTrack,
  setCachedIsrcTrack,
} from '@/lib/dsp-enrichment/cache';
import {
  extractImageUrls,
  lookupByIsrc,
} from '@/lib/dsp-enrichment/providers/apple-music';
import { lookupMusicBrainzByIsrc } from '@/lib/dsp-enrichment/providers/musicbrainz';
import type {
  AppleMusicTrack,
  MusicBrainzRecording,
} from '@/lib/dsp-enrichment/types';
import { normalizeIsrc } from '@/lib/youtube-library/isrc';

type CatalogSource = 'file' | 'apple-music' | 'musicbrainz';

interface CatalogValue<T> {
  readonly value: T;
  readonly source: CatalogSource;
}

interface CatalogFields {
  title: string;
  artists: readonly string[];
  genre: string;
  releaseDate: string;
  label: string;
  artworkUrl: string;
}

type CatalogMetadata = {
  readonly [K in keyof CatalogFields]?: CatalogValue<CatalogFields[K]>;
};

type CatalogProvider = Exclude<CatalogSource, 'file'>;

function fillMissing(
  current: CatalogMetadata,
  candidate: Partial<CatalogFields>,
  source: CatalogProvider
): CatalogMetadata {
  const text = (field: Exclude<keyof CatalogFields, 'artists'>) => {
    const value = candidate[field]?.trim();
    return current[field] ?? (value ? { value, source } : undefined);
  };
  const artists = candidate.artists?.map(name => name.trim()).filter(Boolean);
  return {
    title: text('title'),
    artists:
      current.artists ??
      (artists?.length ? { value: artists, source } : undefined),
    genre: text('genre'),
    releaseDate: text('releaseDate'),
    label: text('label'),
    artworkUrl: text('artworkUrl'),
  };
}

async function appleTrack(isrc: string): Promise<AppleMusicTrack | null> {
  const cached = getCachedIsrcTrack<AppleMusicTrack>(isrc);
  if (cached) return cached;
  const track = await lookupByIsrc(isrc);
  if (
    !track?.attributes?.isrc ||
    normalizeIsrc(track.attributes.isrc) !== isrc
  ) {
    return null;
  }
  setCachedIsrcTrack(isrc, track);
  return track;
}

async function musicBrainzRecording(
  isrc: string
): Promise<MusicBrainzRecording | null> {
  const cacheKey = `musicbrainz:${isrc}`;
  const cached = getCachedIsrcTrack<MusicBrainzRecording>(cacheKey);
  if (cached) return cached;
  const recordings = await lookupMusicBrainzByIsrc(isrc);
  // The same ISRC can be returned for multiple recordings. Leave gaps when
  // the lookup cannot identify a unique set of credits.
  if (recordings.length !== 1) return null;
  const [recording] = recordings;
  setCachedIsrcTrack(cacheKey, recording);
  return recording;
}

/** Resolve missing catalog values for a matched recording's ISRC. */
export async function enrichAudioCatalog(
  matchedIsrc: string,
  current: CatalogMetadata
): Promise<{
  metadata: CatalogMetadata;
  failedSources: readonly CatalogProvider[];
}> {
  let metadata = current;
  const failedSources: CatalogProvider[] = [];
  const isrc = normalizeIsrc(matchedIsrc);
  if (!isrc) return { metadata, failedSources };

  if (
    !metadata.title ||
    !metadata.artists ||
    !metadata.genre ||
    !metadata.releaseDate ||
    !metadata.artworkUrl
  ) {
    try {
      const track = (await appleTrack(isrc))?.attributes;
      if (track) {
        metadata = fillMissing(
          metadata,
          {
            title: track.name,
            artists: [track.artistName],
            genre: track.genreNames?.find(genre => genre.trim()),
            releaseDate: track.releaseDate,
            artworkUrl: extractImageUrls(track.artwork)?.large,
          },
          'apple-music'
        );
      }
    } catch {
      failedSources.push('apple-music');
    }
  }

  if (!metadata.title || !metadata.artists || !metadata.releaseDate) {
    try {
      const recording = await musicBrainzRecording(isrc);
      if (recording) {
        metadata = fillMissing(
          metadata,
          {
            title: recording.title,
            artists: recording['artist-credit']?.map(
              credit => credit.name || credit.artist.name
            ),
            releaseDate:
              recording['first-release-date'] ??
              recording.releases
                ?.flatMap(release => (release.date ? [release.date] : []))
                .sort()[0],
          },
          'musicbrainz'
        );
      }
    } catch {
      failedSources.push('musicbrainz');
    }
  }

  return { metadata, failedSources };
}

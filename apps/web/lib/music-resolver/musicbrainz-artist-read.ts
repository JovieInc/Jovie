import 'server-only';

import { createHash } from 'node:crypto';
import { CACHE_TTL } from '@/lib/cache/tags';
import { musicBrainzBudget } from '@/lib/dsp-enrichment/providers/musicbrainz-retry';
import type { MusicBrainzArtist } from '@/lib/dsp-enrichment/types';
import { getRedis } from '@/lib/redis';
import {
  type ArtistCandidate,
  type MusicSourceDegradation,
  PROVENANCE_CONFIDENCE,
} from './in-house-contracts';
import { musicBrainzDegradation } from './musicbrainz-degradation';

type Lookup = 'name' | 'url' | 'mbid';
type Entry = { artists: MusicBrainzArtist[]; storedAt: number };

async function live(kind: Lookup, value: string, signal?: AbortSignal) {
  const mb = await import('@/lib/dsp-enrichment/providers/musicbrainz');
  if (kind === 'name') {
    const match = await mb.matchMusicBrainzArtistByName(
      value,
      musicBrainzBudget(signal)
    );
    if (match?.status === 'ambiguous') return match.artists;
    return match?.status === 'found' ? [match.artist] : [];
  }
  let id = value;
  if (kind === 'url') {
    const hits = await mb.lookupMusicBrainzArtistsByUrl(
      value,
      musicBrainzBudget(signal)
    );
    if (hits.length !== 1 || !hits[0]) return hits;
    id = hits[0].id;
  }
  const artist = await mb.getMusicBrainzArtist(id, {
    includeReleaseGroups: true,
    ...(kind === 'url' ? { waitForQuota: true } : {}),
    signal: musicBrainzBudget(signal),
  });
  return artist ? [artist] : [];
}

async function cachedEntry(key: string): Promise<Entry | null> {
  try {
    const entry = await getRedis()?.get<Entry>(key);
    if (
      entry &&
      Number.isFinite(entry.storedAt) &&
      Date.now() - entry.storedAt < CACHE_TTL.WEEK * 1000 &&
      Array.isArray(entry.artists) &&
      entry.artists.length &&
      entry.artists.every(
        a => typeof a?.id === 'string' && typeof a.name === 'string'
      )
    )
      return entry;
  } catch {
    // Redis is optional.
  }
  return null;
}

// Cache only MusicBrainz evidence. Provider links and search results stay request-local.
export function createArtistReader(
  project: (artist: MusicBrainzArtist) => ArtistCandidate,
  signal?: AbortSignal
) {
  let degradation: MusicSourceDegradation | undefined;
  async function read(kind: Lookup, value: string): Promise<ArtistCandidate[]> {
    degradation = undefined;
    const digest = createHash('sha256').update(value).digest('hex');
    const key = `mb:artist:v1:${kind}:${digest}`;
    const cached = await cachedEntry(key);
    signal?.throwIfAborted();
    let artists = cached?.artists;
    if (!cached || Date.now() - cached.storedAt >= CACHE_TTL.DAY * 1000) {
      try {
        artists = await live(kind, value, signal);
        if (artists.length) {
          try {
            await getRedis()?.set(
              key,
              { artists, storedAt: Date.now() },
              { ex: CACHE_TTL.WEEK }
            );
          } catch {
            // A cache write failure cannot invalidate a successful read.
          }
        }
      } catch (error) {
        signal?.throwIfAborted();
        if (!cached) {
          if (kind === 'mbid') throw error;
          degradation = musicBrainzDegradation(error);
          return fallback(kind, value, signal);
        }
        degradation = { source: 'musicbrainz', reason: 'stale' };
      }
    }
    return (artists ?? []).map((artist, _, all) =>
      all.length === 1
        ? project(artist)
        : {
            name: artist.name,
            mbid: artist.id,
            links: [],
            url: `https://musicbrainz.org/artist/${artist.id}`,
          }
    );
  }
  return {
    read,
    get degradation() {
      return degradation;
    },
  };
}

async function fallback(
  kind: 'name' | 'url',
  input: string,
  signal?: AbortSignal
): Promise<ArtistCandidate[]> {
  const { resolveAgentArtist } = await import(
    '@/lib/agent-acquisition/artist-resolution'
  );
  const result = await resolveAgentArtist({ input }, signal);
  if (kind === 'name' && result.status === 'ambiguous_artist') {
    return result.candidates.map(artist => ({
      name: artist.display_name,
      url: artist.source_url,
      mbid: null,
      links: [],
    }));
  }
  if (kind === 'url' && result.status === 'resolved') {
    const { display_name: name, source_url: url, provider } = result.artist;
    return [
      {
        name,
        url,
        mbid: null,
        links: [
          {
            provider,
            url,
            provenance: 'input_url',
            confidence: PROVENANCE_CONFIDENCE.input_url,
          },
        ],
      },
    ];
  }
  throw new Error('Artist sources unavailable');
}

import 'server-only';

import {
  convertMusicBrainzToIsrcMatches,
  type LocalTrackData,
} from '../matching';
import {
  bulkLookupMusicBrainzByIsrc,
  getMusicBrainzArtist,
} from '../providers/musicbrainz';
import type { MusicBrainzArtist } from '../types';

/** MusicBrainz could not answer, so the job must be retried, not concluded. */
export class MusicBrainzUnavailable extends Error {}

async function readMusicBrainz<T>(request: Promise<T>): Promise<T> {
  try {
    return await request;
  } catch (cause) {
    throw new MusicBrainzUnavailable('MusicBrainz unavailable', { cause });
  }
}

/** Every artist credited on the sampled recordings, with their full answer. */
export async function loadMusicBrainzCandidates(tracks: LocalTrackData[]) {
  const isrcs = tracks
    .map(t => t.isrc)
    .filter((isrc): isrc is string => isrc !== null);
  const recordings = await readMusicBrainz(
    bulkLookupMusicBrainzByIsrc(isrcs, true)
  );
  const isrcMatches = convertMusicBrainzToIsrcMatches(
    recordings,
    tracks
  ).filter(m => {
    const name = m.matchedTrack.artistName.toLowerCase();
    return (
      !name.includes('various artists') &&
      !name.includes('various artist') &&
      !name.includes('compilation')
    );
  });
  const artistProfiles = new Map<
    string,
    { url?: string; imageUrl?: string; name?: string }
  >();
  const artists = new Map<string, MusicBrainzArtist>();
  for (const mbid of new Set(isrcMatches.map(m => m.matchedTrack.artistId))) {
    const artist = await readMusicBrainz(
      getMusicBrainzArtist(mbid, { waitForQuota: true })
    );
    if (artist?.id === mbid) {
      artists.set(mbid, artist);
      artistProfiles.set(mbid, {
        url: `https://musicbrainz.org/artist/${mbid}`,
        name: artist.name,
      });
    }
    await new Promise(resolve => setTimeout(resolve, 1100));
  }
  return { recordings, isrcMatches, artists, artistProfiles };
}

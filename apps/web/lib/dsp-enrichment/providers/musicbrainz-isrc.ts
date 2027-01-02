type MusicBrainzRecordingIdentity = {
  id?: string;
  title?: string;
  length?: number;
  'artist-credit'?: Array<{
    name?: string;
    artist?: { id?: string };
  }>;
  releases?: readonly unknown[];
  relations?: readonly unknown[];
};

/**
 * How completely a recording identifies the song. Title and credited artist
 * outweigh a length or a release list. Equal strength breaks on MBID, so
 * MusicBrainz returning the same recordings in a different order cannot
 * change which recording is used.
 */
export function musicBrainzIdentityStrength(
  recording: MusicBrainzRecordingIdentity
): number {
  let strength = 0;
  if (typeof recording.title === 'string' && recording.title.trim()) {
    strength += 4;
  }
  const credit = recording['artist-credit']?.find(
    item => item?.name?.trim() || item?.artist?.id
  );
  if (credit?.name?.trim()) strength += 2;
  if (credit?.artist?.id) strength += 2;
  if (typeof recording.length === 'number' && recording.length > 0) {
    strength += 1;
  }
  if (Array.isArray(recording.releases) && recording.releases.length > 0) {
    strength += 1;
  }
  return strength;
}

export function selectMusicBrainzRecording<
  T extends MusicBrainzRecordingIdentity,
>(recordings: readonly T[]): T | undefined {
  const ranked = recordings.filter(item => item?.id);
  if (ranked.length === 0) return undefined;
  return [...ranked].sort((left, right) => {
    const byStrength =
      musicBrainzIdentityStrength(right) - musicBrainzIdentityStrength(left);
    if (byStrength !== 0) return byStrength;
    return String(left.id).localeCompare(String(right.id));
  })[0];
}

export function hasExactRecording(
  recordings: readonly MusicBrainzRecordingIdentity[] | undefined,
  recording: MusicBrainzRecordingIdentity | undefined
) {
  const artist = recording?.['artist-credit']?.[0]?.artist?.id;
  return (
    recordings?.length === 1 ||
    (recording?.title &&
      recording.relations?.length &&
      recordings?.every(
        other =>
          other.title === recording.title &&
          (other.id === recording.id || !other.relations?.length) &&
          (!other.length || other.length === recording.length) &&
          (!other['artist-credit']?.[0]?.artist?.id ||
            other['artist-credit'][0].artist.id === artist)
      )) ||
    (artist &&
      recording?.title &&
      recording.length &&
      recordings?.every(
        other =>
          other.title === recording.title &&
          other['artist-credit']?.[0]?.artist?.id === artist &&
          (other.id === recording.id || other.length === undefined)
      ))
  );
}

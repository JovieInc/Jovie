interface ReleaseAudioCandidate {
  readonly recordingId: string;
  readonly title: string;
}

function normalizeTitle(title: string): string {
  return title
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();
}

export function matchReleaseAudio<T extends ReleaseAudioCandidate>(
  fileName: string,
  tracks: readonly T[]
): T | null {
  const recordingIds = new Set(tracks.map(track => track.recordingId));
  if (recordingIds.size === 1) return tracks[0] ?? null;

  const stem = fileName.replace(/\.[^.]+$/, '').trim();

  // Try the literal title first so a song such as "99 Luftballons" keeps its
  // number. Only strip a track number when separated by export punctuation.
  const exact = normalizeTitle(stem);
  const withoutTrackNumber = normalizeTitle(
    stem.replace(/^\d{1,3}\s*[-_.]\s*/, '')
  );
  for (const title of new Set([exact, withoutTrackNumber])) {
    if (!title) continue;
    const matches = new Map(
      tracks
        .filter(track => normalizeTitle(track.title) === title)
        .map(track => [track.recordingId, track])
    );
    if (matches.size > 0) {
      return matches.size === 1
        ? (matches.values().next().value ?? null)
        : null;
    }
  }
  return null;
}

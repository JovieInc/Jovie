/**
 * Recording matching for imported placements (JOV-17734). Matching only
 * suggests: ISRC is authoritative, an exact title with the same edition is a
 * suggestion the artist confirms, and a different edition (remix, live, sped
 * up...) or a title shared by several recordings is ambiguous and never
 * preselected. Nothing attaches by title without an explicit confirmation.
 */

export interface PlacementRecordingCandidate {
  readonly id: string;
  readonly title: string;
  readonly isrc: string | null;
}

export type PlacementMatchKind = 'isrc' | 'exact_title' | 'ambiguous' | 'none';

export interface PlacementSongMatch {
  readonly kind: PlacementMatchKind;
  readonly suggestedRecordingId: string | null;
  readonly candidateRecordingIds: readonly string[];
}

const EDITION_WORDS =
  /\b(remix|mix|live|acoustic|edit|version|instrumental|remaster(ed)?|extended|radio|demo|reprise|acapella|a cappella|sped up|slowed|reverb|nightcore|unplugged|stripped|karaoke|cover|vip|dub|clean|explicit)\b/;

function simplify(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Splits "Title (Live) - Acoustic Mix" into base title and edition markers. */
export function parseSongTitle(title: string): {
  readonly base: string;
  readonly edition: string;
} {
  const qualifiers: string[] = [];
  let base = title.replace(/[([](.*?)[)\]]/g, (_match, inner: string) => {
    const text = simplify(inner);
    if (/^(feat|ft|featuring|with)\b/.test(text)) return ' ';
    qualifiers.push(text);
    return ' ';
  });
  const dash = base.match(/\s[-–—]\s(.+)$/);
  if (dash?.[1] && EDITION_WORDS.test(simplify(dash[1]))) {
    qualifiers.push(simplify(dash[1]));
    base = base.slice(0, dash.index);
  }
  base = base.replace(/\s(feat|ft|featuring)\.?\s.*$/i, ' ');
  return {
    base: simplify(base),
    edition: qualifiers.filter(Boolean).sort().join('|'),
  };
}

export function matchPlacementSong(
  song: { readonly title: string; readonly isrc: string | null },
  recordings: readonly PlacementRecordingCandidate[]
): PlacementSongMatch {
  const byIsrc = song.isrc
    ? recordings.filter(
        recording => recording.isrc?.toUpperCase() === song.isrc
      )
    : [];
  if (byIsrc.length === 1 && byIsrc[0]) {
    return {
      kind: 'isrc',
      suggestedRecordingId: byIsrc[0].id,
      candidateRecordingIds: [byIsrc[0].id],
    };
  }
  const wanted = parseSongTitle(song.title);
  const sameBase = recordings.filter(
    recording => parseSongTitle(recording.title).base === wanted.base
  );
  const exact = sameBase.filter(
    recording => parseSongTitle(recording.title).edition === wanted.edition
  );
  // A provider ISRC that matches none of the catalog points at another
  // edition, so a same-title recording is only a candidate, never suggested.
  if (exact.length === 1 && exact[0] && !song.isrc) {
    return {
      kind: 'exact_title',
      suggestedRecordingId: exact[0].id,
      candidateRecordingIds: sameBase.map(recording => recording.id),
    };
  }
  return {
    kind: sameBase.length > 0 ? 'ambiguous' : 'none',
    suggestedRecordingId: null,
    candidateRecordingIds: sameBase.map(recording => recording.id),
  };
}

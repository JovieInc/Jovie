import { normalizeIsrc } from '@/lib/youtube-library/isrc';
import { parseAudioTitleFromFileName } from './constants';

export interface AudioMatchTrack {
  readonly recordingId: string;
  readonly releaseId: string;
  readonly releaseTitle: string;
  readonly title: string;
  readonly isrc?: string | null;
  readonly durationMs?: number | null;
  readonly artist?: string | null;
  readonly explicit?: boolean | null;
}

export interface AudioMatchTags {
  readonly title?: string;
  readonly isrc?: string;
  readonly durationMs?: number;
  readonly artist?: string;
  readonly explicit?: boolean;
}

type MatchReason =
  | 'isrc'
  | 'title-duration'
  | 'filename'
  | 'stem'
  | 'ambiguous'
  | 'duration-mismatch'
  | 'release-context'
  | 'foreign-isrc'
  | 'unmatched';

export interface AudioUploadMatch {
  readonly kind: 'attach' | 'reference' | 'review' | 'draft';
  readonly confidence: 'high' | 'low';
  readonly reason: MatchReason;
  readonly title: string;
  readonly track: AudioMatchTrack | null;
  readonly recordingId: string | null;
}

function normalize(value: string): string {
  return value
    .normalize('NFKD')
    .toLowerCase()
    .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .replace(/\b(?:featuring|feat|ft)\b|&/g, ' featuring ')
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim();
}

export function matchAudioUpload({
  fileName,
  tags = {},
  catalog,
  releaseId,
}: {
  readonly fileName: string;
  readonly tags?: AudioMatchTags;
  readonly catalog: readonly AudioMatchTrack[];
  readonly releaseId?: string;
}): AudioUploadMatch {
  const filenameTitle = parseAudioTitleFromFileName(
    fileName.replace(/^\d{1,3}\s*[-_.]\s*/, '')
  );
  const title = tags.title?.trim() || filenameTitle;
  const result = (
    kind: AudioUploadMatch['kind'],
    reason: MatchReason,
    track: AudioMatchTrack | null = null,
    recordingId = track?.recordingId ?? null
  ): AudioUploadMatch => ({
    kind,
    confidence: kind === 'review' ? 'low' : 'high',
    reason,
    title,
    track,
    recordingId,
  });

  const isrc = tags.isrc && normalizeIsrc(tags.isrc);
  const isrcMatches = isrc
    ? catalog.filter(track => track.isrc && normalizeIsrc(track.isrc) === isrc)
    : [];
  if (isrc && isrcMatches.length === 0) return result('draft', 'foreign-isrc');

  const artist = tags.artist && normalize(tags.artist);
  const inRelease = (track: AudioMatchTrack) =>
    !releaseId || track.releaseId === releaseId;
  const artistMatches = catalog
    .filter(inRelease)
    .filter(
      track => !artist || !track.artist || normalize(track.artist) === artist
    );
  const stem =
    /^(.+?)\s+(?:-|–|—|_)\s*(?:drums?|bass|guitars?|keys|vocals?|percussion|synths?|stem(?:s)?)\.[^.]+$/i.exec(
      fileName.replace(/^\d{1,3}\s*[-_.]\s*/, '')
    );
  if (stem) {
    const releases = new Map<string, AudioMatchTrack>();
    for (const track of isrc ? isrcMatches.filter(inRelease) : artistMatches) {
      if (normalize(stem[1]) === normalize(track.title)) {
        releases.set(track.releaseId, track);
      }
    }
    if (releases.size === 1) {
      return result('reference', 'stem', releases.values().next().value);
    }
    return result('review', 'stem');
  }

  if (isrcMatches.length) {
    const recordings = new Set(isrcMatches.map(track => track.recordingId));
    if (recordings.size > 1) return result('review', 'ambiguous');

    const placements = isrcMatches.filter(inRelease);
    if (placements.length === 1) return result('attach', 'isrc', placements[0]);
    return result(
      'review',
      'release-context',
      null,
      isrcMatches[0].recordingId
    );
  }

  const exact = artistMatches.filter(
    track =>
      normalize(title) !== '' &&
      normalize(track.title) === normalize(title) &&
      (tags.explicit == null ||
        track.explicit == null ||
        tags.explicit === track.explicit)
  );

  if (tags.durationMs != null && exact.length > 0) {
    const duration = tags.durationMs;
    const close = exact.filter(
      track =>
        track.durationMs != null &&
        Math.abs(track.durationMs - duration) <= 2000
    );
    if (close.length === 1 && exact.every(track => track.durationMs != null)) {
      return result('attach', 'title-duration', close[0]);
    }
    return close.length > 0 || exact.some(track => track.durationMs == null)
      ? result('review', 'ambiguous', exact.length === 1 ? exact[0] : null)
      : result(
          'review',
          'duration-mismatch',
          exact.length === 1 ? exact[0] : null
        );
  }

  if (!tags.title && tags.explicit == null && exact.length === 1) {
    return result('attach', 'filename', exact[0]);
  }
  if (exact.length) {
    return result('review', 'ambiguous', exact.length === 1 ? exact[0] : null);
  }

  // Filename overlap is a suggestion. Extra words can identify a different mix.
  const filename = normalize(filenameTitle);
  const possible = artistMatches.filter(track => {
    const candidate = normalize(track.title);
    return (
      candidate &&
      (` ${filename} `.includes(` ${candidate} `) ||
        ` ${candidate} `.includes(` ${filename} `))
    );
  });
  if (filename && possible.length) {
    return result(
      'review',
      'filename',
      possible.length === 1 ? possible[0] : null
    );
  }
  return result('draft', 'unmatched');
}

/**
 * YouTube video content classification (JOV-5136)
 *
 * Content type describes the subject or treatment (e.g. a live performance).
 * Shorts is a presentation format that can overlap any content type. The
 * legacy 'short' label remains valid for stored rows, but this metadata-only
 * classifier cannot establish Shorts eligibility.
 */

export type YouTubeVideoContentType =
  | 'music_video'
  | 'live_performance'
  | 'lyric_video'
  | 'short'
  | 'vlog'
  | 'other';

export interface ClassifyInput {
  readonly title: string;
  readonly description: string | null;
  readonly durationSeconds: number | null;
}

export interface ClassificationResult {
  readonly contentType: YouTubeVideoContentType;
  readonly confidence: number;
  readonly rationale: string;
}

const LYRIC_VIDEO_PATTERN = /\blyrics?\s+video\b/i;
const LIVE_PATTERN = /\blive\s+(?:at|from|session|performance)\b|\(live\)/i;
const MUSIC_VIDEO_TITLE_PATTERN = /\b(?:official video|music video)\b/i;
const VLOG_PATTERN = /\bvlog\b/i;

/**
 * Infer a content type from title cues. Description and duration are
 * insufficient to establish a visual treatment or a Shorts format.
 */
export function classifyYouTubeVideo(
  video: ClassifyInput
): ClassificationResult {
  const title = video.title ?? '';

  if (LYRIC_VIDEO_PATTERN.test(title)) {
    return {
      contentType: 'lyric_video',
      confidence: 0.85,
      rationale: 'lyric_video: title matches lyric-video pattern',
    };
  }

  if (LIVE_PATTERN.test(title)) {
    return {
      contentType: 'live_performance',
      confidence: 0.8,
      rationale: 'live_performance: title matches live-performance pattern',
    };
  }

  if (MUSIC_VIDEO_TITLE_PATTERN.test(title)) {
    return {
      contentType: 'music_video',
      confidence: 0.7,
      rationale: 'music_video: title matches official/music-video pattern',
    };
  }

  if (VLOG_PATTERN.test(title)) {
    return {
      contentType: 'vlog',
      confidence: 0.7,
      rationale: 'vlog: title matches vlog pattern',
    };
  }

  return {
    contentType: 'other',
    confidence: 0.5,
    rationale: 'no signals matched',
  };
}

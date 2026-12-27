import { resolvePitchDestination } from './targets';
import { PLATFORM_LIMITS, type PlatformKey } from './types';

export const REWRITE_LIMIT = 6;
export const REWRITES = ['Shorter', 'Warmer', 'Another take'] as const;
export interface DraftText {
  subjectLine: string | null;
  body: string;
}
export interface PitchEdit extends DraftText {
  count: number;
}
export interface PitchSource {
  toolCallId?: string;
  releaseTitle?: string;
  pitch?: DraftText & {
    destinationLabel: string;
    target?: string;
    platform?: string | null;
  };
  pitches?: Record<PlatformKey, string>;
  edits?: Record<string, PitchEdit>;
}
const services = {
  spotify: 'spotify',
  appleMusic: 'apple_music',
  amazon: 'amazon_music',
  generic: null,
} as const;
export function pitchOptions(source: PitchSource) {
  const { pitch, pitches, toolCallId, releaseTitle, edits } = source;
  function option(
    key: string,
    original: DraftText,
    platform: string | null,
    target: string,
    label: string,
    limit?: number
  ) {
    const destination = resolvePitchDestination({ platform, target });
    const provider: (typeof services)[PlatformKey] =
      platform === 'spotify' ||
      platform === 'apple_music' ||
      platform === 'amazon_music'
        ? platform
        : null;
    return {
      key,
      toolCallId,
      releaseTitle,
      original,
      edit: edits?.[key],
      provider,
      label,
      destination,
      limit:
        limit ??
        (platform === 'apple_music'
          ? PLATFORM_LIMITS.appleMusic
          : destination?.characterLimit),
    } as const;
  }
  if (pitch)
    return [
      option(
        'draft',
        { body: pitch.body, subjectLine: pitch.subjectLine },
        pitch.platform ?? null,
        pitch.target ?? 'playlist',
        pitch.destinationLabel
      ),
    ];
  if (!pitches) return [];
  return (Object.keys(services) as PlatformKey[])
    .filter(key => pitches[key])
    .map(key =>
      option(
        key,
        { subjectLine: null, body: pitches[key] },
        services[key],
        'playlist',
        'General',
        PLATFORM_LIMITS[key]
      )
    );
}

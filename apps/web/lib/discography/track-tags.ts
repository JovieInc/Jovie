import { requireDspDisplayName } from '@/lib/dsp-registry';

export const TRACK_TAG_LABELS = {
  title: 'Title',
  artists: 'Artists',
  genre: 'Genre',
  explicit: 'Explicit',
  bpm: 'BPM',
  key: 'Key',
} as const;

export type TrackTagField = keyof typeof TRACK_TAG_LABELS;
export type TrackTagValue = string | string[] | boolean | number | null;
export const TRACK_TAG_FIELDS = Object.keys(
  TRACK_TAG_LABELS
) as TrackTagField[];
export const TRACK_TAG_SOURCES = {
  user: 'Edited by you',
  file_tags: 'From file tags',
  apple_music: requireDspDisplayName('apple_music'),
  measured: 'Measured',
} as const;

export interface TrackTag {
  readonly value: TrackTagValue;
  readonly source: keyof typeof TRACK_TAG_SOURCES;
}

export type TrackTags = Partial<Record<TrackTagField, TrackTag>>;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function validTagValue(
  field: TrackTagField,
  value: unknown
): value is TrackTagValue {
  switch (field) {
    case 'title':
      return typeof value === 'string' && value.trim().length > 0;
    case 'artists':
      return (
        Array.isArray(value) &&
        value.every(artist => typeof artist === 'string')
      );
    case 'explicit':
      return typeof value === 'boolean';
    case 'bpm':
      return (
        value === null ||
        (typeof value === 'number' && Number.isFinite(value) && value > 0)
      );
    default:
      return value === null || typeof value === 'string';
  }
}

export function readTrackTags(
  metadata: Record<string, unknown> | null
): TrackTags {
  const tags = record(metadata?.trackTags);
  const overrides = record(metadata?.userTrackTags);
  const result: TrackTags = {};

  for (const field of TRACK_TAG_FIELDS) {
    const override = record(overrides[field]);
    if (override.source === 'user' && validTagValue(field, override.value)) {
      result[field] = { source: 'user', value: override.value };
      continue;
    }

    const tag = record(tags[field]);
    const { source, value } = tag;
    if (
      (source === 'file_tags' ||
        source === 'apple_music' ||
        source === 'measured') &&
      validTagValue(field, value)
    ) {
      result[field] = { source, value };
    }
  }

  return result;
}

export function parseTrackTagEdit(
  field: TrackTagField,
  draft: string
): TrackTagValue {
  if (
    !TRACK_TAG_FIELDS.includes(field) ||
    typeof draft !== 'string' ||
    draft.length > 500
  ) {
    throw new TypeError('Invalid track tag');
  }

  const value = draft.trim();
  switch (field) {
    case 'title':
      if (!value) throw new TypeError('Enter a title');
      return value;
    case 'artists':
      return value
        .split(',')
        .map(artist => artist.trim())
        .filter(Boolean);
    case 'explicit':
      if (/^yes$/i.test(value)) return true;
      if (/^no$/i.test(value)) return false;
      throw new TypeError('Enter Yes or No for Explicit');
    case 'bpm': {
      if (!value) return null;
      const bpm = Number(value);
      if (!/^\d+(\.\d+)?$/.test(value) || !Number.isFinite(bpm) || bpm <= 0) {
        throw new TypeError('Enter a positive BPM');
      }
      return bpm;
    }
    default:
      return value || null;
  }
}

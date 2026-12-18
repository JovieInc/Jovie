/**
 * Preflight: the lint every Jovie video passes before it posts.
 * Slice 1 covers the text tracks (speech transcript, captions, on-screen
 * text, title, description). Vision and music match come in later slices
 * and add findings of the same shape.
 */

import type { LanguageTerm } from './lists.ts';

/** Where a piece of text lives in the video. */
export const TRACKS = [
  'speech',
  'caption',
  'onscreen',
  'title',
  'description',
] as const;
export type Track = (typeof TRACKS)[number];

/** Timed tracks carry start/end seconds; metadata tracks cover the whole video. */
export const TIMED_TRACKS: ReadonlySet<Track> = new Set([
  'speech',
  'caption',
  'onscreen',
]);

export interface Cue {
  readonly track: Track;
  readonly text: string;
  /** Seconds from the start of the video. Required on timed tracks. */
  readonly start?: number;
  /** Seconds from the start of the video. Required on timed tracks. */
  readonly end?: number;
}

/** Every place a video can post. Each sets its own severity per rule. */
export const DESTINATIONS = [
  'youtube',
  'tiktok',
  'instagram',
  'broadcast',
  'brand-deal',
] as const;
export type Destination = (typeof DESTINATIONS)[number];

export type Pack = 'language' | 'privacy' | 'brand' | 'copy-floor';
export type Severity = 'block' | 'warn' | 'off';

export type FixKind =
  | 'bleep'
  | 'mute'
  | 'cut'
  | 'mask-caption'
  | 'blur'
  | 'edit-text'
  | 'add-disclosure';

export interface Fix {
  readonly kind: FixKind;
  readonly track: Track;
  /** Seconds; absent on metadata fixes. */
  readonly start?: number;
  readonly end?: number;
  /** Replacement text for mask-caption, edit-text and add-disclosure. */
  readonly replacement?: string;
  /** blur needs a frame region, which the vision slice supplies. */
  readonly needsRegion?: boolean;
}

export interface Finding {
  readonly rule: string;
  readonly pack: Pack;
  readonly track: Track;
  readonly start?: number;
  readonly end?: number;
  /** The matched text, masked so reports never repeat a slur in full. */
  readonly match: string;
  readonly message: string;
  readonly severity: Readonly<Record<Destination, Severity>>;
  /** Fixes in order of preference; the first is the default button. */
  readonly fixes: readonly Fix[];
}

export interface DestinationVerdict {
  readonly ok: boolean;
  readonly blocking: number;
  readonly warnings: number;
}

export interface PreflightInput {
  readonly cues: readonly Cue[];
  readonly destinations: readonly Destination[];
  /** Paid or gifted content: needs a disclosure the viewer can see. */
  readonly sponsored?: boolean;
  /** Language lists to use; defaults to ours plus the private slur list. */
  readonly terms?: readonly LanguageTerm[];
}

export interface PreflightResult {
  /** false when any finding blocks any requested destination. */
  readonly ok: boolean;
  readonly destinations: Readonly<
    Partial<Record<Destination, DestinationVerdict>>
  >;
  /** Sorted by time; metadata findings first. */
  readonly findings: readonly Finding[];
  /** false when the private slur list was unavailable, so slurs went unchecked. */
  readonly slurListLoaded: boolean;
}

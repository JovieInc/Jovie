export interface PlaybackState {
  readonly activeTrackId: string | null;
  readonly isPlaying: boolean;
  readonly playbackStatus: 'idle' | 'loading' | 'playing' | 'paused' | 'error';
  readonly lastErrorReason:
    | 'play_rejected'
    | 'media_error'
    | 'missing_source'
    | null;
  readonly volume: number;
  readonly muted: boolean;
  readonly currentTime: number;
  readonly duration: number;
  readonly trackTitle: string | null;
  readonly releaseTitle: string | null;
  readonly artistName: string | null;
  readonly artworkUrl: string | null;
  readonly hasLyrics: boolean;
  /** Analyzed tempo for the active track, when known. Null when absent — never fabricated. */
  readonly bpm: number | null;
  /** Musical/Camelot key for the active track, when known. Null when absent — never fabricated. */
  readonly musicalKey: string | null;
  readonly queueLength: number;
  readonly queueIndex: number;
  readonly hasNext: boolean;
  readonly hasPrevious: boolean;
  /** Bumps per user-started track, never on auto-advance or next/previous. */
  readonly userStartSeq: number;
}

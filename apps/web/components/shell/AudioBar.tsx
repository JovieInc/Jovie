// @coverage-via apps/web/components/shell/__tests__/AudioBar.test.tsx
'use client';

import { HostDrawnInput } from '@jovie/ui';
import {
  AudioLines,
  AudioWaveform,
  Mic2,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { SHORTCUTS } from '@/lib/shortcuts';
import { cn } from '@/lib/utils';
import { AudioPlayButton } from './AudioPlayControl';
import { IconBtn } from './IconBtn';
import { LoopBtn, type LoopMode } from './LoopBtn';
import {
  type ScrubCue,
  ScrubGradient,
  type ScrubLoopSection,
} from './ScrubGradient';
import { Tooltip } from './Tooltip';

export interface AudioBarTrack {
  /** Used for accessible labels and ISRC-style follow-ups elsewhere. */
  readonly id: string;
  readonly title: string;
  readonly artist: string;
  /** When true, surfaces the Karaoke (lyrics) toggle. */
  readonly hasLyrics?: boolean;
  /** Analyzed tempo, when known. Never fabricated — omit rather than guess. */
  readonly bpm?: number | null;
  /** Musical/Camelot key, when known. Never fabricated — omit rather than guess. */
  readonly musicalKey?: string | null;
}

/**
 * AudioBar — flat, in-flow audio player chrome (no card fill/border/shadow).
 *
 * Compact by default: artwork/title live in the caller's left column, this
 * component renders transport (prev / play-pause / next) plus exactly two
 * mode buttons — Karaoke (mic → lyrics) and Waveform. The waveform drawer
 * (seek scrub + elapsed/duration + "BPM · key" facts, when known) only
 * renders while `waveformOn` is true — never in compact. Filled-waveform
 * variant only — alternate variants (hairlines / stereo / RMS / dense bars)
 * lived in the dev picker and were not extracted.
 *
 * Pure presentational component — all state is owned by the caller. Wire
 * `useTrackAudioPlayer()` (or equivalent) into the props at the mount site.
 *
 * @example
 * ```tsx
 * const player = useTrackAudioPlayer();
 * const [waveformOn, setWaveformOn] = useState(false); // compact is default
 * const [loopMode, setLoopMode] = useState<LoopMode>('off');
 *
 * <AudioBar
 *   isPlaying={player.playbackState.isPlaying}
 *   onPlay={() => player.toggleTrack(currentTrack)}
 *   currentTime={player.playbackState.currentTime}
 *   duration={player.playbackState.duration}
 *   loopMode={loopMode}
 *   onCycleLoop={() => setLoopMode(m =>
 *     m === 'off' ? 'track' : m === 'track' ? 'section' : 'off'
 *   )}
 *   waveformOn={waveformOn}
 *   onToggleWaveform={() => setWaveformOn(v => !v)}
 *   track={{ id: 'bahamas-lost-light', title: 'Lost in the Light', artist: 'Bahamas', hasLyrics: true }}
 *   onOpenLyrics={() => router.push(`/app/lyrics/${activeTrackId}`)}
 *   lyricsActive={pathname.startsWith('/app/lyrics/')}
 * />
 * ```
 */
export function AudioBar({
  isPlaying,
  onPlay,
  onSeek,
  onShuffle,
  onPrevious,
  onNext,
  currentTime,
  duration,
  cues,
  loopMode,
  onCycleLoop,
  loopSection,
  waveformOn,
  onToggleWaveform,
  lyricsActive,
  onOpenLyrics,
  onLyricsIntent,
  track,
  className,
}: {
  readonly isPlaying: boolean;
  readonly onPlay: () => void;
  readonly onSeek?: (time: number) => void;
  readonly onShuffle?: () => void;
  readonly onPrevious?: () => void;
  readonly onNext?: () => void;
  readonly currentTime: number;
  readonly duration: number;
  readonly cues?: readonly ScrubCue[];
  readonly loopMode?: LoopMode;
  readonly onCycleLoop?: () => void;
  readonly loopSection?: ScrubLoopSection;
  readonly waveformOn?: boolean;
  readonly onToggleWaveform?: () => void;
  readonly lyricsActive?: boolean;
  readonly onOpenLyrics?: () => void;
  readonly onLyricsIntent?: () => void;
  readonly track: AudioBarTrack;
  readonly className?: string;
}) {
  const transportButtons = (
    <div className='flex h-11 items-center gap-1.5'>
      {onShuffle && (
        <IconBtn
          label='Shuffle'
          tooltipSide='top'
          tone='ghost'
          onClick={onShuffle}
        >
          <Shuffle className='h-3.5 w-3.5' strokeWidth={2.25} />
        </IconBtn>
      )}
      {onPrevious && (
        <IconBtn
          label='Previous'
          shortcut={SHORTCUTS.previousTrack}
          tooltipSide='top'
          tone='ghost'
          onClick={onPrevious}
        >
          <SkipBack className='h-4 w-4' strokeWidth={2.5} fill='currentColor' />
        </IconBtn>
      )}
      <Tooltip
        label={isPlaying ? 'Pause' : 'Play'}
        shortcut={SHORTCUTS.playPause}
        side='top'
      >
        <AudioPlayButton
          isPlaying={isPlaying}
          onClick={onPlay}
          label={isPlaying ? 'Pause (space)' : 'Play (space)'}
          size='bar'
          handoffAnchor
        />
      </Tooltip>
      {onNext && (
        <IconBtn
          label='Next'
          shortcut={SHORTCUTS.nextTrack}
          tooltipSide='top'
          tone='ghost'
          onClick={onNext}
        >
          <SkipForward
            className='h-4 w-4'
            strokeWidth={2.5}
            fill='currentColor'
          />
        </IconBtn>
      )}
      {loopMode && onCycleLoop && (
        <LoopBtn mode={loopMode} onClick={onCycleLoop} />
      )}
    </div>
  );

  // Karaoke (mic → lyrics) and Waveform are the only two mode buttons in the
  // compact bar. Lyrics conditionally hides when the track has none — that
  // still leaves at most these two, never a third.
  const rightCluster = (
    <div
      data-testid='audio-bar-mode-buttons'
      className='flex h-11 items-center gap-1 justify-self-end'
    >
      {track.hasLyrics && onOpenLyrics && (
        <IconBtn
          label={lyricsActive ? 'Close lyrics' : 'Lyrics'}
          shortcut={SHORTCUTS.toggleLyrics}
          onClick={onOpenLyrics}
          onPointerEnter={onLyricsIntent}
          onFocus={onLyricsIntent}
          active={lyricsActive}
          tooltipSide='top'
          tone='ghost'
        >
          <Mic2 className='h-3.5 w-3.5' strokeWidth={2.25} />
        </IconBtn>
      )}
      {typeof waveformOn === 'boolean' && onToggleWaveform && (
        <IconBtn
          label={waveformOn ? 'Hide waveform' : 'Show waveform'}
          shortcut={SHORTCUTS.toggleWaveform}
          onClick={onToggleWaveform}
          active={waveformOn}
          tooltipSide='top'
          tone='ghost'
        >
          {waveformOn ? (
            <AudioLines className='h-3.5 w-3.5' strokeWidth={2.25} />
          ) : (
            <AudioWaveform className='h-3.5 w-3.5' strokeWidth={2.25} />
          )}
        </IconBtn>
      )}
    </div>
  );

  // "BPM · key" facts — only ever built from real analyzed data. Absent
  // fields are omitted rather than guessed, and the whole row disappears
  // when nothing is known.
  const trackFacts = [
    typeof track.bpm === 'number' && Number.isFinite(track.bpm)
      ? `${Math.round(track.bpm)} BPM`
      : null,
    track.musicalKey || null,
  ]
    .filter((part): part is string => Boolean(part))
    .join(' · ');
  const drawerHeight = trackFacts ? 56 : 40;

  return (
    <section
      aria-label='Audio Player'
      className={cn(
        // Visibility is owned by shell parents (e.g. PersistentAudioBar surfaces).
        // Avoid nested `hidden lg:*` here — when Tailwind is active in CI/jsdom,
        // it leaves sibling now-playing chrome visible while hiding transport controls.
        // Bottom band is the 44px transport axis; the waveform drawer opens
        // above it. Parent may own the left now-playing column (JOV-3511).
        'group/bar shrink-0 grid grid-cols-[minmax(240px,_1fr)_auto] gap-3 items-end px-2',
        className
      )}
    >
      {/* Center column: waveform drawer above (collapsible), transport below. */}
      <div className='flex min-w-0 flex-col items-center'>
        <div
          aria-hidden={!waveformOn}
          inert={!waveformOn || undefined}
          className='w-full overflow-hidden'
          style={{
            maxHeight: waveformOn ? drawerHeight : 0,
            opacity: waveformOn ? 1 : 0,
            transform: waveformOn ? 'translateY(0)' : 'translateY(6px)',
            transition: `max-height var(--ds-motion-cinematic-duration) var(--ds-motion-cinematic-easing), opacity var(--ds-motion-cinematic-duration) var(--ds-motion-cinematic-easing), transform var(--ds-motion-cinematic-duration) var(--ds-motion-cinematic-easing)`,
          }}
        >
          <div className='pt-1.5'>
            <ScrubGradient
              currentTime={currentTime}
              duration={duration}
              onSeek={onSeek}
              cues={cues}
              loopMode={loopMode}
              loopSection={loopSection}
            />
          </div>
          {waveformOn && trackFacts ? (
            <div className='pb-1 text-center text-3xs tabular-nums text-tertiary-token'>
              {trackFacts}
            </div>
          ) : null}
        </div>
        {transportButtons}
      </div>
      {rightCluster}
    </section>
  );
}

interface AudioDockVolumeProps {
  readonly volume: number;
  readonly muted: boolean;
  readonly toggleMute: () => void;
  readonly setVolume: (volume: number) => void;
  readonly className?: string;
}

export function AudioDockVolume({
  volume,
  muted,
  toggleMute,
  setVolume,
  className,
}: AudioDockVolumeProps) {
  return (
    <div
      className={cn(
        'flex shrink-0 items-center gap-1 accent-current text-secondary-token',
        className
      )}
    >
      <IconBtn
        label={muted ? 'Unmute' : 'Mute'}
        shortcut={SHORTCUTS.mute}
        onClick={toggleMute}
        tone='ghost'
        tooltipSide='top'
      >
        {muted || volume === 0 ? (
          <VolumeX size={14} aria-hidden='true' />
        ) : (
          <Volume2 size={14} aria-hidden='true' />
        )}
      </IconBtn>
      <HostDrawnInput
        type='range'
        aria-label='Volume'
        min={0}
        max={100}
        value={muted ? 0 : Math.round(volume * 100)}
        onChange={event => setVolume(event.currentTarget.valueAsNumber / 100)}
        className='w-14 cursor-pointer'
      />
    </div>
  );
}

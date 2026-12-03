'use client';

import { type RefObject, useEffect, useRef, useState } from 'react';
import {
  type ArtDecoder,
  decodeArt,
  FLIP_HOLD_MS,
  type FlipMode,
  type FlipPhase,
  flipMode,
  flipTurnMs,
  wantsFlip,
} from './o-flip';

export interface NowPlayingFlipInput {
  readonly seq: number;
  readonly artworkUrl: string | null;
  /** False while the full player (or canvas) owns the transport. */
  readonly sidebarActive: boolean;
  /** Last seq this shell answered; the hook advances it. Survives remounts. */
  readonly handledSeqRef: RefObject<number>;
  readonly decode?: ArtDecoder;
}

export interface NowPlayingFlip {
  readonly phase: FlipPhase;
  readonly mode: FlipMode;
  /** The decoded art, set from the moment the flip is cleared to play. */
  readonly artUrl: string | null;
}

const REST: NowPlayingFlip = { phase: 'rest', mode: 'flip', artUrl: null };

// Whether the last input was a key press: a keyboard-started play snaps
// (motion.md), so it never flips. Tracked once, only while a flip is possible.
let keyboardModality = false;
let modalityBound = false;
function bindModality() {
  if (modalityBound || typeof document === 'undefined') return;
  modalityBound = true;
  document.addEventListener('keydown', () => (keyboardModality = true), true);
  document.addEventListener(
    'pointerdown',
    () => (keyboardModality = false),
    true
  );
}

function prefersReduced(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Plays the O → art → O flip once per user-started track. Local state only:
 * the shell's other consumers never re-render for it. Everything else is
 * timers, cleared on a newer start or unmount.
 */
export function useNowPlayingFlip({
  seq,
  artworkUrl,
  sidebarActive,
  handledSeqRef,
  decode = decodeArt,
}: NowPlayingFlipInput): NowPlayingFlip {
  const [flip, setFlip] = useState<NowPlayingFlip>(REST);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(bindModality, []);

  useEffect(() => {
    const clear = () => {
      for (const t of timers.current) clearTimeout(t);
      timers.current = [];
    };
    return clear;
  }, []);

  useEffect(() => {
    const request = {
      seq,
      handledSeq: handledSeqRef.current,
      artworkUrl,
      sidebarActive,
      hidden: typeof document !== 'undefined' && document.hidden,
      keyboard: keyboardModality,
    };
    if (seq <= handledSeqRef.current) return;
    // Answer this start now, flip or not, so a re-render never replays it.
    handledSeqRef.current = seq;
    if (!wantsFlip(request) || !artworkUrl) return;

    for (const t of timers.current) clearTimeout(t);
    timers.current = [];
    let live = true;
    const mode = flipMode(prefersReduced());
    void decode(artworkUrl).then(ok => {
      // A decode failure or a newer start skips: the O just rests as play.
      if (!live || !ok || handledSeqRef.current !== seq) return;
      const turn = mode === 'fade' ? 0 : flipTurnMs();
      setFlip({ phase: 'art', mode, artUrl: artworkUrl });
      timers.current.push(
        setTimeout(() => {
          setFlip({ phase: 'return', mode, artUrl: artworkUrl });
          timers.current.push(setTimeout(() => setFlip(REST), turn));
        }, turn + FLIP_HOLD_MS)
      );
    });
    return () => {
      live = false;
    };
  }, [seq, artworkUrl, sidebarActive, handledSeqRef, decode]);

  return flip;
}

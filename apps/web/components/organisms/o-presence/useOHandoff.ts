'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  subscribeAudioChromePreChange,
  useAudioChromeSnapshot,
} from '../audio-chrome-state';
import { createOHandoff } from './o-handoff';
import './o-handoff.css';

/**
 * Runs the mini ↔ full handoff off the audio chrome state: the old layout is
 * read just before the state changes, the ghost is mounted right after the
 * new layout commits (before paint), and keyboard-started moves snap.
 */
export function useOHandoff(): void {
  const snapshot = useAudioChromeSnapshot();
  // Creating it touches no DOM; it only reads the page when a move starts.
  const [handoff] = useState(createOHandoff);
  const keyboard = useRef(false);

  useEffect(() => {
    const onKey = () => {
      keyboard.current = true;
    };
    const onPointer = () => {
      keyboard.current = false;
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onPointer, true);
    const off = subscribeAudioChromePreChange((prev, next) => {
      const opening =
        !prev.fullPlayerVisible &&
        next.fullPlayerVisible &&
        prev.compactPlayerVisible;
      const closing =
        prev.fullPlayerVisible &&
        !next.fullPlayerVisible &&
        next.compactPlayerVisible;
      if (opening || closing)
        handoff.capture(opening ? 'open' : 'close', {
          keyboard: keyboard.current,
        });
    });
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onPointer, true);
      off();
      handoff.cancel();
    };
  }, [handoff]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once per snapshot change
  useLayoutEffect(() => {
    handoff.commit();
  }, [handoff, snapshot]);
}

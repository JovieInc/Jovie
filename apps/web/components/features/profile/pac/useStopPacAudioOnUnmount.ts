'use client';

import { useEffect } from 'react';
import { getTrackAudioState } from '@/components/organisms/release-sidebar/useTrackAudioPlayer';

/**
 * Stops an active PAC preview track when the card unmounts (for example when a
 * visitor navigates from a public profile to a smart link where no global
 * audio bar is mounted).
 */
export function useStopPacAudioOnUnmount(
  trackId: string | null,
  stop: () => void
): void {
  useEffect(() => {
    if (!trackId) return;
    return () => {
      if (getTrackAudioState().activeTrackId === trackId) {
        stop();
      }
    };
  }, [stop, trackId]);
}

'use client';

import type { UIMessage } from 'ai';
import { useCallback, useEffect, useState } from 'react';
import {
  deriveMusicStep,
  type RejectedArtist,
} from './onboardingMusicStepTurn';
import type { OnboardingArtistSelection } from './onboardingToolArtifactTypes';

/**
 * Step 2's answers. They stay in the browser: the pick is already confirmed
 * on the server, and only a different artist or a skip changes it there.
 */
export function useOnboardingMusicStep({
  messages,
  selectedArtist,
  isBusy,
  onReopenWhoStep,
  onBackChange,
}: Readonly<{
  messages: readonly UIMessage[];
  selectedArtist: OnboardingArtistSelection | null;
  isBusy: boolean;
  /** Clears the pick; must be stable. */
  onReopenWhoStep: () => void;
  onBackChange?: (back: (() => void) | null) => void;
}>) {
  const [acceptedArtistId, setAcceptedArtistId] = useState<string | null>(null);
  const [rejectedArtist, setRejectedArtist] = useState<RejectedArtist | null>(
    null
  );
  const view = deriveMusicStep({
    messages,
    selectedArtist,
    answeredArtistId: rejectedArtist?.id ?? acceptedArtistId,
    isBusy,
  });
  const canReopen =
    view === null &&
    acceptedArtistId !== null &&
    rejectedArtist === null &&
    deriveMusicStep({
      messages,
      selectedArtist,
      answeredArtistId: null,
      isBusy,
    }) !== null;
  const shown = view?.loading ? null : view?.artist;
  const shownId = shown?.id ?? null;
  const shownName = shown?.name ?? '';

  const reopenWhoStep = useCallback(
    (query: string) => {
      if (!shownId) return;
      onReopenWhoStep();
      setRejectedArtist({ id: shownId, query });
    },
    [onReopenWhoStep, shownId]
  );

  useEffect(() => {
    if (!onBackChange || !shownId || isBusy) return;
    onBackChange(() => reopenWhoStep(shownName));
    return () => onBackChange(null);
  }, [isBusy, onBackChange, reopenWhoStep, shownId, shownName]);

  /** The rejected artist chosen again: nothing to send, step 2 reopens. */
  const reconsider = useCallback(
    (artistId: string | null) => {
      if (!rejectedArtist || artistId !== rejectedArtist.id) return false;
      setRejectedArtist(null);
      return true;
    },
    [rejectedArtist]
  );

  const reopen = useCallback(() => setAcceptedArtistId(null), []);
  const forget = useCallback(() => {
    setAcceptedArtistId(null);
    setRejectedArtist(null);
  }, []);

  return {
    view,
    rejectedArtist,
    accept: () => {
      setRejectedArtist(null);
      setAcceptedArtistId(shownId);
    },
    reject: () => reopenWhoStep(''),
    reconsider,
    /** Step 3's Back. Null when the accepted artist is no longer the last turn. */
    reopen: canReopen ? reopen : null,
    /** Drops both answers once the server no longer knows the artist. */
    forget,
  };
}

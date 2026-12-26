'use client';

import type { UIMessage } from 'ai';
import { useCallback, useEffect, useState } from 'react';
import {
  ONBOARDING_WIDGET_EVENTS,
  parseWidgetEventFromMetadata,
} from '@/lib/chat/onboarding-script/widget-events';
import { deriveAddressStep } from './onboardingAddressStepTurn';
import { getToolParts } from './onboardingChatHelpers';
import { findLastWhoAnswer } from './onboardingMusicStepTurn';
import type { useOnboardingMusicStep } from './useOnboardingMusicStep';

/**
 * Step 3's draft and its way back. What the visitor types stays in the
 * browser until Continue, so going back and forward never loses it.
 */
export function useOnboardingAddressStep({
  messages,
  reviewing,
  isBusy,
  musicStep,
  onBackChange,
}: Readonly<{
  /** Without turns about an artist the visitor turned down. */
  messages: readonly UIMessage[];
  reviewing?: string;
  isBusy: boolean;
  musicStep: ReturnType<typeof useOnboardingMusicStep>;
  onBackChange?: (back: (() => void) | null) => void;
}>) {
  const [draft, setDraft] = useState<{
    readonly suggested: string | null;
    readonly handle: string;
  } | null>(null);
  const [reopenedSkipId, setReopenedSkipId] = useState<string | null>(null);

  const whoAnswer = findLastWhoAnswer(messages);
  const answer = parseWidgetEventFromMetadata(whoAnswer?.metadata);
  const skipId =
    whoAnswer &&
    answer?.onboardingEvent === ONBOARDING_WIDGET_EVENTS.ARTIST_NONE_OF_THESE
      ? whoAnswer.id
      : null;
  const whoReopened = skipId !== null && skipId === reopenedSkipId;
  const waitsForArtist =
    musicStep.view !== null || (musicStep.rejectedArtist !== null && !skipId);
  const view =
    whoReopened || waitsForArtist
      ? null
      : reviewing
        ? { suggestedHandle: reviewing, savingHandle: null }
        : deriveAddressStep(messages, isBusy);
  const suggested = view?.suggestedHandle ?? null;

  const { reopen: reopenMusicStep, forget: forgetArtist } = musicStep;
  const back = useCallback(() => {
    if (skipId) {
      forgetArtist();
      setReopenedSkipId(skipId);
    } else {
      reopenMusicStep?.();
    }
  }, [forgetArtist, reopenMusicStep, skipId]);
  const canGoBack =
    suggested !== null &&
    !isBusy &&
    (skipId !== null || reopenMusicStep !== null);
  useEffect(() => {
    if (!onBackChange || !canGoBack) return;
    onBackChange(back);
    return () => onBackChange(null);
  }, [back, canGoBack, onBackChange]);

  return {
    view,
    handle:
      view?.savingHandle ??
      (draft && draft.suggested === suggested ? draft.handle : suggested) ??
      '',
    onHandleChange: (handle: string) => setDraft({ suggested, handle }),
    /** Step 1 is open again after "Start from scratch". */
    whoReopened,
    scratchName: answer?.scratchName ?? restoredName(messages),
    /** The same way out chosen again: nothing to send, step 3 reopens. */
    resume: () => setReopenedSkipId(null),
  };
}

// Reloaded user messages have no widget metadata. The persisted skip tool
// carries the same name used by the claim.
function restoredName(messages: readonly UIMessage[]) {
  for (const message of messages.toReversed()) {
    for (const { output } of getToolParts(message).toReversed()) {
      if (
        output &&
        typeof output === 'object' &&
        'action' in output &&
        output.action === 'spotify_skipped'
      ) {
        return 'scratchName' in output && typeof output.scratchName === 'string'
          ? output.scratchName
          : '';
      }
    }
  }
  return '';
}

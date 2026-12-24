import type { UIMessage } from 'ai';
import {
  ONBOARDING_WIDGET_EVENTS,
  parseWidgetEventFromMetadata,
  WIDGET_COMPLETION_ACTIONS,
} from '@/lib/chat/onboarding-script/widget-events';
import {
  type HandleAvailabilityResult,
  normalizeHandleCandidate,
} from '@/lib/onboarding/handle-availability';
import {
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
  validateUsernameCore,
} from '@/lib/validation/username-core';
import {
  cleanHandle,
  getToolParts,
  hasToolOutputAction,
  hasWidgetEvent,
  isArtistPickerOutput,
  isHandleCheckOutput,
  isNextStepPayload,
} from './onboardingChatHelpers';

export interface AddressStepView {
  /** The handle the server proposed. Null while it is still working one out. */
  readonly suggestedHandle: string | null;
  /** The handle on its way to the server after Continue. */
  readonly savingHandle: string | null;
}

/**
 * Step 3 opens on the server's proposed handle and stays until the server has
 * the visitor's answer. A decision after the proposal means the visitor is
 * already past it.
 */
export function deriveAddressStep(
  messages: readonly UIMessage[],
  isBusy: boolean
): AddressStepView | null {
  if (hasToolOutputAction(messages, WIDGET_COMPLETION_ACTIONS.HANDLE_CONFIRMED))
    return null;
  const lastUser = messages.findLast(message => message.role === 'user');
  const latestEvent = parseWidgetEventFromMetadata(lastUser?.metadata);

  let savingHandle: string | null = null;
  for (const message of messages) {
    if (message.role !== 'user') continue;
    const event = parseWidgetEventFromMetadata(message.metadata);
    if (event?.onboardingEvent !== ONBOARDING_WIDGET_EVENTS.HANDLE_CONFIRMED)
      continue;
    if (!isBusy || message !== lastUser) return null;
    savingHandle = event.handle ?? null;
  }

  for (const message of messages.toReversed()) {
    for (const { output } of getToolParts(message).toReversed()) {
      if (isHandleCheckOutput(output))
        return { suggestedHandle: cleanHandle(output.handle), savingHandle };
      if (isArtistPickerOutput(output)) return null;
      if (
        isNextStepPayload(output) &&
        output.decision?.kind !== 'needs_more_info'
      )
        return null;
    }
  }

  const skippedArtist =
    latestEvent?.onboardingEvent ===
    ONBOARDING_WIDGET_EVENTS.ARTIST_NONE_OF_THESE;
  return isBusy && skippedArtist
    ? { suggestedHandle: null, savingHandle: null }
    : null;
}

/**
 * What the transcript still has to say after step 3: only what came after the
 * answer. The three steps already showed everything before it.
 */
export function dropAnsweredSteps(
  messages: readonly UIMessage[]
): readonly UIMessage[] {
  const answer = messages.findLastIndex(message =>
    hasWidgetEvent([message], ONBOARDING_WIDGET_EVENTS.HANDLE_CONFIRMED)
  );
  return answer >= 0 && answer < messages.length - 1
    ? messages.slice(answer + 1)
    : messages;
}

/** Accepts a typed handle, an @handle or a pasted jov.ie link. */
export function readTypedHandle(value: string): string {
  return normalizeHandleCandidate(
    value
      .trim()
      .replace(/^(?:https?:\/\/)?(?:www\.)?jov\.ie\//i, '')
      .replace(/[/?#].*$/, '')
      .replaceAll(/\s+/g, '')
  );
}

function describeInvalidHandle(handle: string): string {
  switch (validateUsernameCore(handle).errorCode) {
    case 'TOO_SHORT':
      return `At least ${USERNAME_MIN_LENGTH} characters`;
    case 'TOO_LONG':
      return `No more than ${USERNAME_MAX_LENGTH} characters`;
    case 'STARTS_WITH_NUMBER_OR_HYPHEN':
      return 'Start with a letter';
    case 'ENDS_WITH_HYPHEN':
      return 'End with a letter or a number';
    case 'CONSECUTIVE_HYPHENS':
      return 'One hyphen at a time';
    case 'INVALID_CHARS':
      return 'Only letters, numbers, dots, hyphens and underscores';
    default:
      return 'You can’t use that one';
  }
}

/** The gray line under the headline: the only status this step shows. */
export function describeAddress(
  availability: HandleAvailabilityResult,
  { slow, offers }: Readonly<{ slow: boolean; offers: number }>
): string {
  if (!availability.handle) return 'Type the name you want';
  switch (availability.reason) {
    case 'available':
      return 'It’s yours if you want it';
    case 'checking':
    case 'unknown':
      return slow ? 'Still checking' : 'Checking';
    case 'taken':
      if (offers === 0) return 'Somebody has that one';
      return offers === 1
        ? 'Somebody has that one. This is free'
        : 'Somebody has that one. These are free';
    case 'reserved':
      return 'We’re keeping that one. Try another';
    case 'error':
      return 'We couldn’t check that one';
    case 'invalid_format':
      return describeInvalidHandle(availability.handle);
    default: {
      const _exhaustive: never = availability.reason;
      return _exhaustive;
    }
  }
}

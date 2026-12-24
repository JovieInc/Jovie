import type { UIMessage } from 'ai';
import { ONBOARDING_WIDGET_EVENTS } from '@/lib/chat/onboarding-script/widget-events';
import {
  getInputQuery,
  getToolName,
  getToolParts,
  hasWidgetEvent,
  isArtistPickerOutput,
} from './onboardingChatHelpers';

/** True when a send carries a step-1 choice (an artist pick or the skip). */
export function isWhoStepChoice(metadata: Record<string, unknown> | undefined) {
  return (
    typeof metadata?.spotifyArtistId === 'string' ||
    metadata?.onboardingEvent === ONBOARDING_WIDGET_EVENTS.ARTIST_NONE_OF_THESE
  );
}

/**
 * The latest tool turn is the artist picker, still unanswered: a visitor who
 * comes back halfway lands on step 1 with the query they had typed.
 */
export function findOpenArtistPickerQuery(
  messages: readonly UIMessage[]
): string | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const parts = getToolParts(messages[i]);
    if (parts.length === 0) continue;
    const picker = parts.find(
      part => getToolName(part) === 'searchSpotifyArtist'
    );
    if (!picker) return null;
    // A finished picker turn (a skip, a pick) is not open. Only an open
    // picker, or one still streaming its output, brings step 1 back.
    if (picker.output !== undefined && !isArtistPickerOutput(picker.output))
      return null;
    const output = isArtistPickerOutput(picker.output) ? picker.output : null;
    return output?.query ?? getInputQuery(picker) ?? '';
  }
  return null;
}

/** A send held while the security check runs. */
export type PendingSend = {
  readonly text: string;
  readonly metadata?: Record<string, unknown>;
  readonly onSent?: () => void;
};

export type SubmitOutcome = 'sent' | 'pending' | 'ignored';

/**
 * Step 1 owns a fresh visit and a return to an unanswered artist picker.
 * Starter handoffs, intents and handle entries keep their own first turn.
 */
export function isWhoStepActive({
  messages,
  isBlankEntry,
  artistKnown,
  openPickerQuery,
  rejectedArtist = false,
}: Readonly<{
  messages: readonly UIMessage[];
  isBlankEntry: boolean;
  artistKnown: boolean;
  openPickerQuery: string | null;
  /** Step 2 sent the visitor back to say who they are. */
  rejectedArtist?: boolean;
}>): boolean {
  if (
    artistKnown ||
    hasWidgetEvent(messages, ONBOARDING_WIDGET_EVENTS.ARTIST_NONE_OF_THESE)
  )
    return false;
  return (
    rejectedArtist ||
    (isBlankEntry && messages.length === 0) ||
    openPickerQuery !== null
  );
}

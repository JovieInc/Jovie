import 'server-only';
import type { UIMessage } from 'ai';
import { renderLine, type ScriptLine, type ScriptStepId } from './script';
import {
  ONBOARDING_WIDGET_EVENTS,
  type OnboardingGuardedStep,
  parseWidgetEventFromMetadata,
  WIDGET_COMPLETION_ACTIONS,
} from './widget-events';

type PickLine = (stepId: ScriptStepId) => ScriptLine;

export interface SpotifySkipTurn {
  readonly line: ScriptLine;
  readonly text: string;
  readonly toolEvents: readonly {
    readonly toolName: string;
    readonly input: Record<string, unknown>;
    readonly output: Record<string, unknown>;
  }[];
  readonly guardedStep: OnboardingGuardedStep;
}

/** True when the visitor skipped Spotify via None of These or a skip tool. */
export function historyShowsSpotifySkip(
  skippedTool: unknown,
  noneOfTheseEvent: unknown
): boolean {
  return Boolean(skippedTool || noneOfTheseEvent);
}

const TYPED_SPOTIFY_SKIP =
  /^\s*(?:skip|skip (?:it|this|spotify)|continue without spotify|no spotify|not on spotify|i'?m not on spotify|none of these)\s*[.!]*\s*$/i;

/**
 * True when the visitor typed a skip at an open artist picker instead of
 * tapping it, so a failed Spotify search never strands them (JOV-16140).
 */
export function isTypedSpotifySkip(
  openPicker: unknown,
  message: UIMessage | null | undefined
): boolean {
  if (!openPicker || !message) return false;
  const text = message.parts
    .map(part => (part.type === 'text' ? part.text : ''))
    .join('');
  return TYPED_SPOTIFY_SKIP.test(text);
}

/** Advance past Spotify into the handle card after an explicit skip. */
export function buildSpotifySkipTurn(input: {
  readonly pick: PickLine;
  readonly handle: string;
  readonly queryHint: string;
  readonly scratchName?: string;
}): SpotifySkipTurn {
  const { pick, handle, queryHint } = input;
  const line = pick('handle');
  return {
    line,
    text: renderLine(line, { handle }),
    toolEvents: [
      {
        toolName: 'searchSpotifyArtist',
        input: { query: queryHint || null },
        output: {
          action: WIDGET_COMPLETION_ACTIONS.SPOTIFY_SKIPPED,
          ...(input.scratchName ? { scratchName: input.scratchName } : {}),
          query: queryHint || null,
          summary: 'Skipped Spotify match.',
        },
      },
      {
        toolName: 'checkHandle',
        input: { handle },
        output: {
          action: 'check_handle',
          handle,
          summary: `Checking @${handle}.`,
        },
      },
    ],
    guardedStep: 'handle',
  };
}

export function isNoneOfTheseEvent(
  event: { readonly onboardingEvent?: string } | null
): boolean {
  return (
    event?.onboardingEvent === ONBOARDING_WIDGET_EVENTS.ARTIST_NONE_OF_THESE
  );
}

/**
 * Step 1's "Start from scratch" (JOV-17962) can be the very first turn, before
 * any role is known. It goes to the no-Spotify path, never back to the role
 * question.
 */
export function turnSkipsSpotify(turn: UIMessage | null | undefined): boolean {
  return Boolean(
    turn && isNoneOfTheseEvent(parseWidgetEventFromMetadata(turn.metadata))
  );
}

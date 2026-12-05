import 'server-only';
import type { UIMessage } from 'ai';
import type { OnboardingTurnState } from '@/lib/chat/tools/onboarding-tool-impls';
import {
  CONFIDENCE_THRESHOLD,
  classifyOnboardingText,
  type IntentClassification,
  isFaqIntent,
} from './classifier';
import {
  decideFallbackTurn,
  type FallbackTurn,
  handleCardEventForConfirmation,
  resolveGuardedStep,
  type ServerArtistConfirmation,
} from './engine';
import {
  pickLine,
  renderLine,
  type ScriptLine,
  type ScriptStepId,
} from './script';
import {
  type OnboardingGuardedStep,
  parseWidgetEventFromMetadata,
} from './widget-events';

/** Routes card events and free text to a scripted onboarding reply. */
export interface RoutedTurn {
  readonly kind: 'script';
  readonly turn: FallbackTurn;
  readonly classification: IntentClassification | null;
  readonly guardedStep: OnboardingGuardedStep;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function textOf(message: UIMessage | null): string {
  if (!message) return '';
  return (message.parts ?? [])
    .map(part =>
      part.type === 'text' &&
      typeof (part as { text?: unknown }).text === 'string'
        ? (part as { text: string }).text
        : ''
    )
    .join('');
}

function lastOfRole(
  messages: readonly UIMessage[],
  role: UIMessage['role']
): UIMessage | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (message?.role === role) return message;
  }
  return null;
}

function scriptedLine(stepId: ScriptStepId, sessionId: string): ScriptLine {
  return pickLine(stepId, sessionId);
}

function pickerEvent(query: string) {
  return {
    toolName: 'searchSpotifyArtist',
    input: { query },
    output: {
      action: 'open_artist_picker',
      query: query || null,
      summary: 'Pick the matching Spotify artist.',
    },
  } as const;
}

/** Turn for a picker selection, built from the already-confirmed artist. */
export function turnFromArtistConfirmation(
  confirmation: ServerArtistConfirmation,
  state: OnboardingTurnState,
  uiMessages: readonly UIMessage[] = []
): FallbackTurn {
  const hasData = state.spotifyFollowers !== null;
  const line = scriptedLine(
    hasData ? 'confirm_artist' : 'confirm_artist_no_data',
    state.sessionId
  );
  const part = confirmation.historyMessage.parts[0] as unknown as
    | { input: Record<string, unknown>; output: Record<string, unknown> }
    | undefined;
  return {
    line,
    text: renderLine(line, {
      name: state.spotifyArtistName,
      followers: state.spotifyFollowers,
    }),
    // The line points at the handle card below, so the card ships in this
    // turn (same builder as the engine's confirmation path).
    toolEvents: part
      ? [
          {
            toolName: 'confirmSpotifyArtist',
            input: part.input,
            output: part.output,
          },
          handleCardEventForConfirmation(uiMessages, state.spotifyArtistName),
        ]
      : [],
    guardedStep: 'artist_select',
  };
}

function clarifyTurn(sessionId: string): FallbackTurn {
  const line = scriptedLine('clarify', sessionId);
  return {
    line,
    text: renderLine(line, {}),
    toolEvents: [pickerEvent('')],
    guardedStep: 'artist_search',
  };
}

function faqStepId(intent: IntentClassification['intent']): ScriptStepId {
  switch (intent) {
    case 'faq_price':
      return 'faq_price';
    case 'faq_time':
      return 'faq_time';
    case 'faq_ownership':
      return 'faq_ownership';
    case 'faq_spotify':
      return 'faq_spotify';
    default:
      return 'faq_what';
  }
}

function isArtistStep(step: OnboardingGuardedStep): boolean {
  return step === 'role' || step === 'artist_search';
}

export interface RouteInput {
  readonly uiMessages: readonly UIMessage[];
  /** State for this turn. Not mutated by routing. */
  readonly state: OnboardingTurnState;
  /** Set when the latest message is a fresh picker selection. */
  readonly artistConfirmation: ServerArtistConfirmation | null;
}

export async function routeOnboardingTurn(
  input: RouteInput
): Promise<RoutedTurn> {
  const { uiMessages, state, artistConfirmation } = input;
  const latest = lastOfRole(uiMessages, 'user');
  const guardedStep = resolveGuardedStep({ uiMessages, state });
  const canSearchArtist =
    isArtistStep(guardedStep) &&
    (!state.profileDraft?.roles.length ||
      state.profileDraft.activeRole === 'artist');

  // 1. The rail owns widget events and picker selections.
  if (artistConfirmation) {
    return {
      kind: 'script',
      turn: turnFromArtistConfirmation(artistConfirmation, state, uiMessages),
      classification: null,
      guardedStep: 'artist_select',
    };
  }
  const widgetEvent = latest
    ? parseWidgetEventFromMetadata(latest.metadata)
    : null;
  const metadata = latest && isRecord(latest.metadata) ? latest.metadata : null;
  if (widgetEvent || typeof metadata?.spotifyArtistId === 'string') {
    return {
      kind: 'script',
      turn: await decideFallbackTurn({ uiMessages, state }),
      classification: null,
      guardedStep,
    };
  }

  // 2. Free text through the system-1 classifier.
  const text = textOf(latest);
  const hasArtistPicker = uiMessages.some(message =>
    message.parts.some(
      part =>
        'output' in part &&
        isRecord(part.output) &&
        part.output.action === 'open_artist_picker'
    )
  );
  const classification = classifyOnboardingText(
    text,
    guardedStep,
    !hasArtistPicker
  );

  if (classification.confidence >= CONFIDENCE_THRESHOLD) {
    if (classification.intent === 'role_answer') {
      return {
        kind: 'script',
        turn: await decideFallbackTurn({
          uiMessages,
          state,
          // Music advances to a blank artist field; other roles continue
          // their existing source question without a Spotify query.
          openPickerQuery:
            state.profileDraft?.activeRole === 'artist' ? '' : undefined,
        }),
        classification,
        guardedStep,
      };
    }
    if (isFaqIntent(classification.intent)) {
      const line = scriptedLine(
        faqStepId(classification.intent),
        state.sessionId
      );
      // At an artist step the picker comes with the answer, so the visitor
      // can act on it. Later steps keep their widget; the answer stands alone.
      const toolEvents = canSearchArtist ? [pickerEvent('')] : [];
      return {
        kind: 'script',
        turn: {
          line,
          text: renderLine(line, {}),
          toolEvents,
          guardedStep,
        },
        classification,
        guardedStep,
      };
    }
    const openPickerQuery =
      classification.intent === 'artist_name' && canSearchArtist
        ? (classification.slot ?? undefined)
        : undefined;
    return {
      kind: 'script',
      turn: await decideFallbackTurn({ uiMessages, state, openPickerQuery }),
      classification,
      guardedStep,
    };
  }

  // Unclear text keeps the current step actionable.
  return {
    kind: 'script',
    turn: canSearchArtist
      ? clarifyTurn(state.sessionId)
      : await decideFallbackTurn({ uiMessages, state }),
    classification,
    guardedStep,
  };
}

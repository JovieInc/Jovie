// Pure message/tool-output parsing helpers extracted from OnboardingChat.
// Type guards + transforms, no JSX/hooks -- a testable logic module.

import { type UIMessage } from 'ai';
import type { ChatErrorType, MessagePart } from '@/components/jovie/types';
import {
  GATEWAY_BUDGET_EXCEEDED_ERROR_CODE,
  GATEWAY_BUDGET_EXCEEDED_USER_MESSAGE,
  GATEWAY_INSUFFICIENT_FUNDS_ERROR_CODE,
  GATEWAY_INSUFFICIENT_FUNDS_USER_MESSAGE,
  isGatewayBudgetExceededError,
  isGatewayInsufficientFundsError,
} from '@/lib/ai/gateway-errors';
import {
  CONTINUE_WITHOUT_SPOTIFY_COPY,
  ONBOARDING_WIDGET_EVENTS,
  type OnboardingWidgetEventType,
  parseWidgetEventFromMetadata,
} from '@/lib/chat/onboarding-script/widget-events';
import { readOnboardingCatalogPreview } from '@/lib/onboarding/catalog-preview';
import { readOnboardingProfileDraft } from '@/lib/onboarding/profile-draft';
import { type CheckoutCardPayload } from './ChatProposeCheckoutCard';
import { type NextStepCardPayload } from './ChatProposeNextStepCard';
import {
  type ArtistConfirmedOutput,
  type ArtistPickerOutput,
  type HandleCheckOutput,
  type OnboardingArtistSelection,
  type SocialLinkOutput,
} from './OnboardingToolArtifacts';
import type {
  OnboardingProfileArtist,
  OnboardingProfileBuilderState,
} from './onboardingProfileRailState';

export { savePreview } from './onboardingProfileRailState';

export const THINKING_PLACEHOLDER_ID = 'thinking-placeholder';

export function getMessageText(message: UIMessage): string {
  return (message.parts ?? [])
    .filter(
      (p): p is { type: 'text'; text: string } =>
        p.type === 'text' && typeof p.text === 'string'
    )
    .map(p => p.text)
    .join('');
}

export type ToolPart = MessagePart & {
  readonly type: string;
  readonly toolName?: string;
  readonly toolCallId?: string;
  readonly input?: unknown;
  readonly output?: unknown;
  readonly state?: string;
};

export function isToolPart(part: unknown): part is ToolPart {
  if (!part || typeof part !== 'object') return false;
  const type = (part as { type?: unknown }).type;
  return (
    type === 'dynamic-tool' ||
    (typeof type === 'string' && type.startsWith('tool-'))
  );
}

export function getToolName(part: ToolPart): string {
  if (part.toolName) return part.toolName;
  // Convention: AI SDK emits parts of type `tool-<name>` when output is present.
  return part.type.startsWith('tool-')
    ? part.type.slice('tool-'.length)
    : part.type;
}

/**
 * Extract tool parts from a message. Returns the structured parts (not text)
 * so the renderer can decide between rich cards (proposeNextStep,
 * proposeCheckout) and the chip fallback for the rest.
 */
export function getToolParts(message: UIMessage): readonly ToolPart[] {
  return ((message.parts ?? []) as readonly MessagePart[]).filter(isToolPart);
}

export interface ToolOutputWithAction {
  readonly action?: string;
}

export function isNextStepPayload(
  output: unknown
): output is NextStepCardPayload & { readonly claimHandle?: string } {
  return (
    typeof output === 'object' &&
    output !== null &&
    (output as ToolOutputWithAction).action === 'propose_next_step'
  );
}

/**
 * Whether the transcript's latest completed `proposeNextStep` decision is
 * terminal (`waitlist` or `instant_access`). Mirrors the claim route's
 * `deriveTerminalDecisionKind`: such a transcript is waiting on a claim
 * handoff, so a restored copy must claim on mount instead of waiting for a
 * turn the visitor has no reason to send.
 */
export function endsInTerminalNextStep(
  messages: readonly UIMessage[]
): boolean {
  return terminalNextStep(messages) !== null;
}

export function terminalNextStep(messages: readonly UIMessage[]) {
  for (const message of messages.toReversed()) {
    for (const part of getToolParts(message).toReversed()) {
      if (getToolName(part) !== 'proposeNextStep') continue;
      if (part.state !== 'output-available') continue;
      if (!isNextStepPayload(part.output)) continue;
      const kind = part.output.decision?.kind;
      return kind === 'waitlist' || kind === 'instant_access'
        ? {
            id: message.id,
            flowId:
              messages.find(turn => turn.role === 'user')?.id ?? message.id,
            payload: part.output,
          }
        : null;
    }
  }
  return null;
}

export function isCheckoutPayload(
  output: unknown
): output is CheckoutCardPayload {
  return (
    typeof output === 'object' &&
    output !== null &&
    (output as ToolOutputWithAction).action === 'propose_checkout'
  );
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function isArtistPickerOutput(
  output: unknown
): output is ArtistPickerOutput {
  return asRecord(output)?.action === 'open_artist_picker';
}

export function isArtistConfirmedOutput(
  output: unknown
): output is ArtistConfirmedOutput {
  return asRecord(output)?.action === 'spotify_artist_confirmed';
}

export function isHandleCheckOutput(
  output: unknown
): output is HandleCheckOutput {
  const action = asRecord(output)?.action;
  return action === 'check_handle' || action === 'handle_confirmed';
}

export function isSocialLinkOutput(
  output: unknown
): output is SocialLinkOutput {
  const action = asRecord(output)?.action;
  return action === 'propose_social_link' || action === 'social_attached';
}

export function getInputQuery(part: ToolPart): string | null {
  const input = asRecord(part.input);
  return typeof input?.query === 'string' ? input.query : null;
}

/** True when any message carries a tool output with the given `action`. */
export function hasToolOutputAction(
  messages: readonly UIMessage[],
  action: string
): boolean {
  for (const message of messages) {
    for (const part of getToolParts(message)) {
      if (asRecord(part.output)?.action === action) return true;
    }
  }
  return false;
}

/** True when any user message carries the given widget event metadata. */
export function hasWidgetEvent(
  messages: readonly UIMessage[],
  eventType: OnboardingWidgetEventType
): boolean {
  for (const message of messages) {
    if (message.role !== 'user') continue;
    if (
      parseWidgetEventFromMetadata(message.metadata)?.onboardingEvent ===
      eventType
    ) {
      return true;
    }
  }
  return false;
}

export function findLastAssistantMessageId(messages: readonly UIMessage[]) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (
      message.role === 'assistant' &&
      message.id !== THINKING_PLACEHOLDER_ID
    ) {
      return message.id;
    }
  }
  return null;
}

export function getOnboardingErrorMessage(
  message: string,
  errorCode?: string,
  type: ChatErrorType = 'unknown'
): string {
  switch (errorCode) {
    case 'TURNSTILE_REQUIRED':
      return 'Complete the security check to send your message.';
    case 'RATE_LIMITED':
      // The server's `message` names the specific cap that tripped and the
      // next step (e.g. "sign up to keep going") — keep it instead of
      // flattening every denial to generic copy.
      return (
        message.trim() || 'Too many messages were sent. Try again in a moment.'
      );
    case 'RATE_LIMIT_UNAVAILABLE':
      return 'Chat is temporarily unavailable. Try again in a moment.';
    case 'AUTH_REQUIRED':
      return 'Sign in to continue this chat.';
    case 'INVALID_ONBOARDING_PAYLOAD':
    case 'INVALID_MESSAGES':
      return 'Jovie could not send that message. Try again.';
    case 'SESSION_SECRET_NOT_CONFIGURED':
    case 'TURNSTILE_NOT_CONFIGURED':
    case 'ONBOARDING_CHAT_PERSISTENCE_FAILED':
    case 'INTERNAL_ERROR':
      return 'Chat is temporarily unavailable. Try again in a moment.';
    case GATEWAY_INSUFFICIENT_FUNDS_ERROR_CODE:
      return GATEWAY_INSUFFICIENT_FUNDS_USER_MESSAGE;
    case GATEWAY_BUDGET_EXCEEDED_ERROR_CODE:
      return GATEWAY_BUDGET_EXCEEDED_USER_MESSAGE;
    default:
      break;
  }

  if (/authentication service is initializing/i.test(message)) {
    return 'Jovie is still connecting. Try again in a moment.';
  }
  if (type === 'network' || /failed to fetch/i.test(message)) {
    return 'Jovie could not reach the chat service.';
  }
  if (type === 'rate_limit') {
    return 'Too many messages were sent. Try again in a moment.';
  }
  if (/unauthorized|authentication required|auth_required/i.test(message)) {
    return 'Sign in to continue this chat.';
  }
  if (isGatewayInsufficientFundsError(message)) {
    return GATEWAY_INSUFFICIENT_FUNDS_USER_MESSAGE;
  }
  if (isGatewayBudgetExceededError(message)) {
    return GATEWAY_BUDGET_EXCEEDED_USER_MESSAGE;
  }
  return 'Jovie could not send your message. Try again.';
}

export function artistFromSelection(
  artist: OnboardingArtistSelection | null
): OnboardingProfileArtist | null {
  if (!artist) return null;
  return {
    id: artist.id,
    name: artist.name,
    url: artist.url,
    imageUrl: artist.imageUrl ?? null,
    followers: artist.followers ?? null,
    popularity: artist.popularity ?? null,
    genres: [],
    dspMatches: [
      {
        id: 'spotify',
        label: 'Spotify',
        platform: 'spotify',
        url: artist.url,
      },
    ],
  };
}

export function artistFromConfirmedOutput(
  output: ArtistConfirmedOutput
): OnboardingProfileArtist | null {
  const artist = output.artist;
  if (!artist) return null;
  return {
    id: artist.id,
    name: artist.name,
    url: artist.url,
    imageUrl: artist.imageUrl ?? null,
    followers: artist.followers ?? null,
    popularity: artist.popularity ?? null,
    genres: artist.genres ?? [],
    catalog: readOnboardingCatalogPreview(asRecord(output)?.catalog),
    dspMatches: [
      {
        id: 'spotify',
        label: 'Spotify',
        platform: 'spotify',
        url: artist.url,
      },
      ...(artist.dspMatches ?? []),
    ],
  };
}

export function cleanHandle(handle: string | undefined): string | null {
  const cleaned = handle?.replace(/^@/, '').trim().toLowerCase();
  return cleaned || null;
}

export function deriveProfileBuilderState({
  messages,
  selectedArtist,
}: {
  readonly messages: readonly UIMessage[];
  readonly selectedArtist: OnboardingArtistSelection | null;
}): OnboardingProfileBuilderState {
  let artist = artistFromSelection(selectedArtist);
  let artistConfirmed = false;
  let handle: string | null = null;
  let confirmedHandle: string | null = null;
  const socialLinks: string[] = [];
  let profileDraft: OnboardingProfileBuilderState['profileDraft'] = null;

  for (const message of messages) {
    profileDraft = readOnboardingProfileDraft(message.metadata) ?? profileDraft;
    if (
      hasWidgetEvent([message], ONBOARDING_WIDGET_EVENTS.ARTIST_NONE_OF_THESE)
    ) {
      // The visitor turned the artist and its handle down.
      artist = null;
      artistConfirmed = false;
      handle = null;
    }
    for (const part of getToolParts(message)) {
      const output = part.output;
      profileDraft = readOnboardingProfileDraft(output) ?? profileDraft;

      if (isArtistConfirmedOutput(output)) {
        const confirmedArtist = artistFromConfirmedOutput(output);
        artist = confirmedArtist ?? artist;
        artistConfirmed =
          Boolean(confirmedArtist) || Boolean(output.spotifyArtistId);
      }

      if (isHandleCheckOutput(output)) {
        handle = cleanHandle(output.handle) ?? handle;
        if (output.action === 'handle_confirmed') {
          confirmedHandle = cleanHandle(output.handle) ?? confirmedHandle;
        }
      }

      if (isSocialLinkOutput(output) && output.url) {
        socialLinks.push(output.url);
      }
    }
  }

  return {
    profileDraft,
    artist,
    artistConfirmed,
    handleConfirmed: confirmedHandle !== null,
    // Confirmed server output wins over stale proposals.
    handle: confirmedHandle ?? handle,
    socialLinks,
  };
}

export function rollbackFailedUserTurn(
  messages: readonly UIMessage[],
  failedText: string | null | undefined
): readonly UIMessage[] {
  const trimmedFailed = failedText?.trim();
  if (!trimmedFailed) return messages;

  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message.role !== 'user') continue;
    if (getMessageText(message).trim() === trimmedFailed) {
      const draft = onboardingDraft(message);
      return draft && !parseWidgetEventFromMetadata(message.metadata)?.handle
        ? openArtistDraft(draft)
        : messages.slice(0, index);
    }
    break;
  }

  return messages;
}

/** Only carry the local name/link draft, never a prior account's transcript. */
export function onboardingDraft(message?: UIMessage): string {
  if (message?.role !== 'user') return '';
  const event = parseWidgetEventFromMetadata(message.metadata);
  if (event) return event.scratchName ?? event.handle ?? '';
  const text = getMessageText(message);
  if (text.startsWith('Selected: ')) return text.slice('Selected: '.length, 70);
  return /^https?:\/\/open\.spotify\.com\/artist\//i.test(text)
    ? text.slice(0, 120)
    : '';
}

export function restoreOnboardingStep(
  messages: UIMessage[],
  draft = ''
): UIMessage[] {
  const last = messages.at(-1);
  // A reserved user turn can precede the server's confirmation by several
  // seconds. Never turn it into an accepted artist or a saved address.
  if (last?.role === 'user') {
    const event = parseWidgetEventFromMetadata(last.metadata);
    if (event?.onboardingEvent === ONBOARDING_WIDGET_EVENTS.HANDLE_CONFIRMED) {
      const prior = messages.slice(0, -1);
      // An address can be edited after the proposal. Seed that draft, then
      // let the normal availability query check it again before Continue.
      const proposal = prior.findLast(m =>
        getToolParts(m).some(p => isHandleCheckOutput(p.output))
      );
      if (!proposal || !event.handle) return prior;
      return prior.map(message =>
        message !== proposal
          ? message
          : {
              ...message,
              parts: message.parts.map(part => {
                if (
                  !('output' in part) ||
                  !('state' in part) ||
                  part.state !== 'output-available' ||
                  !isHandleCheckOutput(part.output) ||
                  part.output.action !== 'check_handle'
                )
                  return part;
                return {
                  ...part,
                  output: { ...part.output, handle: event.handle },
                };
              }),
            }
      );
    }
    draft = onboardingDraft(last) || draft;
    if (
      !draft &&
      !event &&
      !asRecord(last.metadata)?.spotifyArtistId &&
      getMessageText(last) !== CONTINUE_WITHOUT_SPOTIFY_COPY
    )
      return messages;
  } else if (messages.length) return messages;
  return draft ? openArtistDraft(draft) : [];
}

// The existing open-picker view seeds the field without executing a tool.
function openArtistDraft(query: string): UIMessage[] {
  return [
    {
      id: 'restore-artist-draft',
      role: 'assistant',
      parts: [
        {
          type: 'tool-searchSpotifyArtist',
          toolCallId: 'restore-artist-draft',
          state: 'output-available',
          input: { query },
          output: { action: 'open_artist_picker', query },
        },
      ],
    },
  ];
}

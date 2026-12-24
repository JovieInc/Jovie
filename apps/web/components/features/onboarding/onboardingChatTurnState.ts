import type { UIMessage } from 'ai';
import type { OnboardingTurnstileStatus } from './OnboardingTurnstile';
import { THINKING_PLACEHOLDER_ID } from './onboardingChatHelpers';

const BLOCKED_TURNSTILE_TOKEN_STATUSES: ReadonlySet<
  OnboardingTurnstileStatus | undefined
> = new Set(['expired', 'timeout', 'error', 'unsupported', 'unconfigured']);

export function isTurnstileTokenUsable(
  token: string | null,
  status: OnboardingTurnstileStatus | undefined
): boolean {
  if (!token) return false;
  return !BLOCKED_TURNSTILE_TOKEN_STATUSES.has(status);
}

export function getDisplayMessages(
  messages: readonly UIMessage[],
  shouldShowThinking: boolean
): readonly UIMessage[] {
  if (!shouldShowThinking) {
    return messages;
  }

  return [
    ...messages,
    {
      id: THINKING_PLACEHOLDER_ID,
      role: 'assistant',
      parts: [],
    },
  ];
}

export function getOnboardingComposerPlaceholder(
  handleDraft: string | null,
  hasConversationStarted: boolean
) {
  if (handleDraft) return 'Confirm handle or type a different one…';
  return hasConversationStarted
    ? 'Reply to Jovie…'
    : 'Artist, release, or link...';
}
